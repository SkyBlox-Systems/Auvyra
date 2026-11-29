// A stand-in mail server that speaks just enough SMTP for a real client, and shows tests what arrived.
import { createServer } from "node:http";
import { createServer as createTcpServer } from "node:net";

const SMTP_PORT = 4025;
const API_PORT = 4026;
const USERNAME = "station";
const PASSWORD = "mail-password";

let messages = [];

const decodeQuotedPrintable = (text) => {
  const bytes = text.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/g, (_, hex) => `%${hex}`).replace(/%(?![0-9A-F]{2})/g, "%25");
  return decodeURIComponent(bytes);
};

/** Headers wrap onto new lines, and each part of the body has its own encoding. */
function parseMessage(raw) {
  const split = raw.indexOf("\r\n\r\n");
  const head = raw.slice(0, split).replace(/\r\n[ \t]+/g, " ");
  const header = (name) => new RegExp(`^${name}: (.*)$`, "im").exec(head)?.[1] ?? "";
  const boundary = /boundary="?([^"\r\n;]+)"?/.exec(head)?.[1];
  const sections = boundary ? raw.slice(split).split(`--${boundary}`).slice(1, -1) : [raw];
  const parts = sections.map((section) => {
    const end = section.indexOf("\r\n\r\n");
    const headers = section.slice(0, end);
    const body = section.slice(end + 4).trimEnd();
    const content = /quoted-printable/i.test(headers) ? decodeQuotedPrintable(body) : /base64/i.test(headers) ? Buffer.from(body, "base64").toString() : body;
    return { html: /text\/html/i.test(headers), content };
  });
  return {
    subject: header("Subject"),
    from: header("From"),
    listUnsubscribe: header("List-Unsubscribe"),
    listUnsubscribePost: header("List-Unsubscribe-Post"),
    text: parts.find((part) => !part.html)?.content ?? "",
    html: parts.find((part) => part.html)?.content ?? "",
  };
}

createTcpServer((socket) => {
  socket.setEncoding("utf8");
  let buffer = "";
  let inData = false;
  let recipients = [];
  const say = (line) => socket.write(`${line}\r\n`);

  socket.on("error", () => undefined);
  socket.on("data", (chunk) => {
    buffer += chunk;
    for (;;) {
      if (inData) {
        const end = buffer.indexOf("\r\n.\r\n");
        if (end === -1) return;
        const raw = buffer.slice(0, end).replace(/\r\n\.\./g, "\r\n.");
        buffer = buffer.slice(end + 5);
        inData = false;
        for (const to of recipients) messages.push({ to, ...parseMessage(raw) });
        recipients = [];
        say("250 Accepted");
        continue;
      }
      const end = buffer.indexOf("\r\n");
      if (end === -1) return;
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const verb = line.split(" ")[0].toUpperCase();
      if (verb === "EHLO") socket.write("250-mock.example.com\r\n250-AUTH PLAIN\r\n250 8BITMIME\r\n");
      else if (verb === "HELO" || verb === "MAIL" || verb === "RSET") say("250 OK");
      else if (verb === "AUTH") {
        const [, username, password] = Buffer.from(line.split(" ")[2] ?? "", "base64").toString().split("\0");
        say(username === USERNAME && password === PASSWORD ? "235 Authenticated" : "535 Authentication failed");
      } else if (verb === "RCPT") {
        recipients.push(/<(.+)>/.exec(line)?.[1] ?? "");
        say("250 OK");
      } else if (verb === "DATA") {
        inData = true;
        say("354 Go ahead");
      } else if (verb === "QUIT") {
        say("221 Bye");
        socket.end();
      } else say("502 Not implemented");
    }
  });
  say("220 mock.example.com ESMTP");
}).listen(SMTP_PORT, "0.0.0.0", () => console.log(`mock smtp on ${SMTP_PORT}`));

createServer((request, response) => {
  if (request.method === "DELETE") messages = [];
  response.writeHead(200, { "Content-Type": "application/json" });
  response.end(JSON.stringify(messages));
}).listen(API_PORT, "0.0.0.0");
