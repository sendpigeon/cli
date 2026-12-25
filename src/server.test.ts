import { beforeEach, describe, expect, it } from "vitest";
import { createApp, parseEmailRequest } from "./server.js";
import { clearEmails, getEmails } from "./storage.js";

describe("parseEmailRequest", () => {
	it("parses valid email with html", () => {
		const result = parseEmailRequest({
			from: "sender@example.com",
			to: "recipient@example.com",
			subject: "Hello",
			html: "<p>Hi</p>",
		});

		expect("data" in result).toBe(true);
		if ("data" in result) {
			expect(result.data.from).toBe("sender@example.com");
			expect(result.data.to).toBe("recipient@example.com");
			expect(result.data.subject).toBe("Hello");
			expect(result.data.html).toBe("<p>Hi</p>");
		}
	});

	it("parses valid email with text", () => {
		const result = parseEmailRequest({
			from: "sender@example.com",
			to: "recipient@example.com",
			subject: "Hello",
			text: "Plain text",
		});

		expect("data" in result).toBe(true);
		if ("data" in result) {
			expect(result.data.text).toBe("Plain text");
		}
	});

	it("accepts array of recipients", () => {
		const result = parseEmailRequest({
			from: "sender@example.com",
			to: ["a@b.com", "c@d.com"],
			subject: "Hello",
			html: "<p>Hi</p>",
		});

		expect("data" in result).toBe(true);
		if ("data" in result) {
			expect(result.data.to).toEqual(["a@b.com", "c@d.com"]);
		}
	});

	it("returns error for null body", () => {
		const result = parseEmailRequest(null);
		expect("error" in result).toBe(true);
		if ("error" in result) {
			expect(result.error).toBe("Invalid request body");
		}
	});

	it("returns error for missing from", () => {
		const result = parseEmailRequest({
			to: "recipient@example.com",
			subject: "Hello",
			html: "<p>Hi</p>",
		});

		expect("error" in result).toBe(true);
		if ("error" in result) {
			expect(result.error).toContain("from");
		}
	});

	it("returns error for missing to", () => {
		const result = parseEmailRequest({
			from: "sender@example.com",
			subject: "Hello",
			html: "<p>Hi</p>",
		});

		expect("error" in result).toBe(true);
		if ("error" in result) {
			expect(result.error).toContain("to");
		}
	});

	it("returns error for missing subject", () => {
		const result = parseEmailRequest({
			from: "sender@example.com",
			to: "recipient@example.com",
			html: "<p>Hi</p>",
		});

		expect("error" in result).toBe(true);
		if ("error" in result) {
			expect(result.error).toContain("subject");
		}
	});

	it("returns error for missing html and text", () => {
		const result = parseEmailRequest({
			from: "sender@example.com",
			to: "recipient@example.com",
			subject: "Hello",
		});

		expect("error" in result).toBe(true);
		if ("error" in result) {
			expect(result.error).toContain("html or text");
		}
	});

	it("returns multiple missing fields", () => {
		const result = parseEmailRequest({});

		expect("error" in result).toBe(true);
		if ("error" in result) {
			expect(result.error).toContain("from");
			expect(result.error).toContain("to");
			expect(result.error).toContain("subject");
		}
	});

	it("includes optional headers", () => {
		const result = parseEmailRequest({
			from: "sender@example.com",
			to: "recipient@example.com",
			subject: "Hello",
			html: "<p>Hi</p>",
			headers: { "X-Custom": "value" },
		});

		expect("data" in result).toBe(true);
		if ("data" in result) {
			expect(result.data.headers).toEqual({ "X-Custom": "value" });
		}
	});

	it("includes optional attachments", () => {
		const result = parseEmailRequest({
			from: "sender@example.com",
			to: "recipient@example.com",
			subject: "Hello",
			html: "<p>Hi</p>",
			attachments: [{ filename: "doc.pdf", content: "base64content" }],
		});

		expect("data" in result).toBe(true);
		if ("data" in result) {
			expect(result.data.attachments).toHaveLength(1);
		}
	});
});

describe("createApp", () => {
	const email = JSON.stringify({
		from: "a@example.com",
		to: "b@example.com",
		subject: "Hello",
		html: "<p>Hi</p>",
	});

	function postEmail(contentType: string) {
		return createApp({ loopbackOnly: true }).request(
			"http://localhost:4100/v1/emails",
			{ method: "POST", headers: { "Content-Type": contentType }, body: email },
		);
	}

	beforeEach(() => clearEmails());

	it.each(["application/json", "application/json; charset=utf-8"])(
		"accepts %s",
		async (contentType) => {
			expect((await postEmail(contentType)).status).toBe(200);
			expect(getEmails()).toHaveLength(1);
		},
	);

	it.each(["text/plain", "text/plain; application/json"])(
		"rejects %s",
		async (contentType) => {
			expect((await postEmail(contentType)).status).toBe(415);
			expect(getEmails()).toHaveLength(0);
		},
	);

	it.each(["localhost", "127.0.0.1", "[::1]"])(
		"allows loopback host %s",
		async (host) => {
			const app = createApp({ loopbackOnly: true });
			const res = await app.request(`http://${host}:4100/api/emails`);
			expect(res.status).toBe(200);
		},
	);

	it("rejects other hosts when loopback only", async () => {
		const app = createApp({ loopbackOnly: true });
		const res = await app.request("http://rebind.example:4100/api/emails");
		expect(res.status).toBe(403);
	});

	it("allows other hosts when exposed", async () => {
		const app = createApp({ loopbackOnly: false });
		const res = await app.request("http://mailcatcher:4100/api/emails");
		expect(res.status).toBe(200);
	});
});
