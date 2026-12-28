// A plain mail server on this machine that keeps what it is sent, for tests of the sign-in codes the server emails
// (server/testing/fake-smtp.ts is the one with TLS and sign-in, for the Email tools).
import { createServer, type AddressInfo } from "node:net";

export interface SignInMailbox {
  /** What PSV_SIGNIN_SMTP_URL is set to. */
  url: string;
  /** Every message received, as its raw lines joined by newlines. */
  messages: string[];
  /** How many messages went to this address. */
  sentTo(email: string): number;
  /** The code in the latest message to this address. */
  code(email: string): string;
  close(): Promise<void>;
}

export async function startSignInMailbox(): Promise<SignInMailbox> {
  const messages: string[] = [];
  const server = createServer((socket) => {
    let lines: string[] | null = null;
    let buffer = "";
    socket.on("error", () => {});
    socket.write("220 fake.local ESMTP\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      let end: number;
      while ((end = buffer.indexOf("\r\n")) >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (lines) {
          if (line === ".") { messages.push(lines.join("\n")); lines = null; socket.write("250 queued\r\n"); } else lines.push(line);
          continue;
        }
        const verb = line.slice(0, 4).toUpperCase();
        if (verb === "EHLO") socket.write("250-fake.local\r\n250 8BITMIME\r\n");
        else if (verb === "DATA") { lines = []; socket.write("354 go on\r\n"); }
        else if (verb === "QUIT") socket.end("221 bye\r\n");
        else socket.write("250 ok\r\n");
      }
    });
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const to = (email: string) => messages.filter((message) => message.includes(`To: ${email}`));
  return {
    url: `smtp://127.0.0.1:${(server.address() as AddressInfo).port}`,
    messages,
    sentTo: (email) => to(email).length,
    code(email) {
      const found = /(\d{4}) (\d{4})/.exec(to(email).at(-1) ?? "");
      if (!found) throw new Error(`no sign-in code was mailed to ${email}`);
      return found[1]! + found[2]!;
    },
    close: () => new Promise<void>((done) => { server.close(() => done()); }),
  };
}
