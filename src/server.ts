import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { simpleParser } from "mailparser";
import { SMTPServer } from "smtp-server";
import { addEmail, clearEmails, getEmail, getEmails } from "./storage.js";

const LOOPBACK_ADDRESSES = ["127.0.0.1", "::1"];
const LOOPBACK_HOSTNAMES = ["localhost", "127.0.0.1", "[::1]"];

type ServerOptions = {
	host?: string;
	httpPort: number;
	smtpPort: number;
	enableSmtp: boolean;
};

type EmailRequest = {
	from: string;
	to: string | string[];
	subject: string;
	html?: string;
	text?: string;
	headers?: Record<string, string>;
	attachments?: Array<{ filename: string; content: string }>;
};

export function parseEmailRequest(
	body: unknown,
): { data: EmailRequest } | { error: string } {
	if (typeof body !== "object" || body === null) {
		return { error: "Invalid request body" };
	}

	const req = body as Record<string, unknown>;

	const checks: [boolean, string][] = [
		[typeof req.from === "string", "from"],
		[typeof req.to === "string" || Array.isArray(req.to), "to"],
		[typeof req.subject === "string", "subject"],
		[
			typeof req.html === "string" || typeof req.text === "string",
			"html or text",
		],
	];

	const missing = checks.filter(([valid]) => !valid).map(([, field]) => field);

	if (missing.length > 0) {
		return { error: `Missing required fields: ${missing.join(", ")}` };
	}

	return {
		data: {
			from: req.from as string,
			to: req.to as string | string[],
			subject: req.subject as string,
			html: typeof req.html === "string" ? req.html : undefined,
			text: typeof req.text === "string" ? req.text : undefined,
			headers: req.headers as Record<string, string> | undefined,
			attachments: req.attachments as EmailRequest["attachments"],
		},
	};
}

function isLoopbackUrl(url: string): boolean {
	return LOOPBACK_HOSTNAMES.includes(new URL(url).hostname);
}

function isJsonContentType(contentType: string | undefined): boolean {
	return contentType?.split(";")[0].trim().toLowerCase() === "application/json";
}

// IPv6 loopback may be disabled; 127.0.0.1 still serves localhost.
function handleListenError(address: string, err: Error): void {
	const code = "code" in err ? err.code : undefined;
	const isUnavailable = code === "EADDRNOTAVAIL" || code === "EAFNOSUPPORT";
	if (address === "::1" && isUnavailable) return;
	throw err;
}

export function createApp({ loopbackOnly }: { loopbackOnly: boolean }): Hono {
	const __filename = fileURLToPath(import.meta.url);
	const __dirname = dirname(__filename);
	const uiPath = join(__dirname, "ui");

	const app = new Hono();

	if (loopbackOnly) {
		// Blocks DNS rebinding: a website's own domain resolving to 127.0.0.1
		app.use("*", async (c, next) => {
			if (!isLoopbackUrl(c.req.url)) {
				return c.json({ error: "Forbidden host" }, 403);
			}
			await next();
		});
	}

	app.get("/health", (c) => c.json({ status: "ok" }));

	app.post("/v1/emails", async (c) => {
		// Forces a CORS preflight, so other websites can't submit emails
		if (!isJsonContentType(c.req.header("content-type"))) {
			return c.json({ error: "Content-Type must be application/json" }, 415);
		}

		let body: unknown;
		try {
			body = await c.req.json();
		} catch {
			return c.json({ error: "Invalid JSON body" }, 400);
		}

		const result = parseEmailRequest(body);
		if ("error" in result) {
			return c.json({ error: result.error }, 400);
		}

		const { data } = result;
		const email = addEmail({
			from: data.from,
			to: data.to,
			subject: data.subject,
			html: data.html,
			text: data.text,
			headers: data.headers,
			attachments: data.attachments?.map((a) => ({
				filename: a.filename,
				size: a.content?.length ?? 0,
			})),
			source: "http",
		});
		console.log(`  📧 ${email.from} → ${email.to}: ${email.subject}`);
		return c.json({ id: email.id });
	});

	app.get("/api/emails", (c) => c.json(getEmails()));

	app.get("/api/emails/:id", (c) => {
		const email = getEmail(c.req.param("id"));
		if (!email) {
			return c.json({ error: "Not found" }, 404);
		}
		return c.json(email);
	});

	app.delete("/api/emails", (c) => {
		clearEmails();
		console.log("  🗑️  Cleared all emails");
		return c.json({ ok: true });
	});

	app.use("/*", serveStatic({ root: uiPath }));

	return app;
}

function createSmtpServer(): SMTPServer {
	return new SMTPServer({
		authOptional: true,
		disabledCommands: ["STARTTLS"],
		onData(stream, _session, callback) {
			simpleParser(stream, (err, parsed) => {
				if (err) {
					callback(err);
					return;
				}
				const toAddress = Array.isArray(parsed.to)
					? parsed.to.map((t) => t.text).join(", ")
					: (parsed.to?.text ?? "unknown");

				const email = addEmail({
					from: parsed.from?.text ?? "unknown",
					to: toAddress,
					subject: parsed.subject ?? "(no subject)",
					html: parsed.html || undefined,
					text: parsed.text,
					source: "smtp",
				});
				console.log(
					`  📧 [SMTP] ${email.from} → ${email.to}: ${email.subject}`,
				);
				callback();
			});
		},
	});
}

export function startServer(options: ServerOptions): void {
	const app = createApp({ loopbackOnly: !options.host });
	const addresses = options.host ? [options.host] : LOOPBACK_ADDRESSES;

	for (const address of addresses) {
		const http = serve({
			fetch: app.fetch,
			port: options.httpPort,
			hostname: address,
		});
		http.on("error", (err: Error) => handleListenError(address, err));

		if (options.enableSmtp) {
			const smtp = createSmtpServer();
			smtp.on("error", (err) => handleListenError(address, err));
			smtp.listen(options.smtpPort, address);
		}
	}
}
