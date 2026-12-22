/** Encodes a JSON-RPC message as "Content-Length: N\r\n\r\n" plus N bytes of UTF-8 JSON. */
export function encode(message: object): Buffer {
  const body = Buffer.from(JSON.stringify(message));
  return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]);
}

/** Returns a function that takes stream chunks and yields each complete message. A chunk may end inside a character, so it buffers bytes. */
export function decoder<Message>(): (chunk: Buffer) => Generator<Message> {
  let buffer = Buffer.alloc(0);
  return function* (chunk) {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const headerEnd = buffer.indexOf("\r\n\r\n");
      if (headerEnd < 0) return;
      const length = /content-length: *(\d+)/i.exec(buffer.toString("latin1", 0, headerEnd));
      if (!length) throw new Error("Message header has no Content-Length");
      const end = headerEnd + 4 + Number(length[1]);
      if (buffer.length < end) return;
      const body = buffer.toString("utf8", headerEnd + 4, end);
      buffer = buffer.subarray(end);
      yield JSON.parse(body);
    }
  };
}
