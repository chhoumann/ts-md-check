// The parts of the TypeScript 7.1 content mapper protocol this mapper uses.
// The full schema ships with TypeScript: typescript/schemas/contentmapper.schema.json

/** A verbatim segment: [virtualStart, length, originalStart, length, kind 0]. */
export type Segment = [virtualStart: number, virtualLength: number, originalStart: number, originalLength: number, kind: 0];

/** Policy 1 means "expect": hide semantic errors in the virtual range, and report one at the original range if there are none. */
type Directive = [originalStart: number, originalLength: number, virtualStart: number, virtualEnd: number, policy: 1];

export interface Output {
  text: string;
  extension: ".ts" | ".tsx";
  mappings: Segment[];
  diagnosticDirectives?: {
    unusedExpectDirectiveDiagnostics: { code: number; messageText: string }[];
    directives: Directive[];
  };
}

export interface Diagnostic {
  messageText: string;
  start: number;
  length: number;
  code: number;
}

export interface TransformResult extends Output {
  diagnostics: Diagnostic[];
  supplemental: Output[];
}
