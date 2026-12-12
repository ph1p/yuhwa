export interface SourceFile {
  path: string;
  text: string;
}

export interface Ref {
  field: string;
  type: string;
  many: boolean;
}

export interface Decl {
  name: string;
  id: string;
  label: string;
  sub?: string;
  file: string;
  exported: boolean;
  attrs: string[];
  methods: string[];
  extends: string[];
  implements: string[];
  refs: Ref[];
}

export interface Scan {
  decls: Decl[];
  /** the first syntax problem, as an offset into the text */
  error?: { pos: number; text: string };
}
