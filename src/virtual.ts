import type { Segment } from "./protocol.ts";

/** Builds virtual code together with its span map, so segments are always ordered, disjoint and in bounds. */
export class Virtual {
  text = "";
  readonly mappings: Segment[] = [];
  readonly source: string;

  constructor(source: string) {
    this.source = source;
  }

  /** Appends code that has no counterpart in the source. */
  synth(code: string): this {
    this.text += code;
    return this;
  }

  /**
   * Appends a slice of the source, mapped one-to-one. U+FFFD stays unmapped, because it can stand for a byte that is
   * not UTF-8. TypeScript compares mapped text with the original bytes and rejects the whole file if they differ.
   */
  verbatim(start: number, end: number): this {
    for (const { 0: { length }, index } of this.source.slice(start, end).matchAll(/[^\uFFFD]+/g))
      this.mappings.push([this.text.length + index, length, start + index, length, 0]);
    return this.synth(this.source.slice(start, end));
  }
}
