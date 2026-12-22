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

  /** Appends a slice of the source, mapped one-to-one. */
  verbatim(start: number, end: number): this {
    if (end > start) this.mappings.push([this.text.length, end - start, start, end - start, 0]);
    return this.synth(this.source.slice(start, end));
  }
}
