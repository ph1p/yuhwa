// The comment token. `//` starts a comment at the start of a line or after
// whitespace, the same rule as lex() in packages/yuhwa/src/core/parse.ts, so
// `a//b` and `https://example.com` stay text. A regex token cannot look
// behind, so the scanner skips the whitespace itself and checks the column.
#include "tree_sitter/parser.h"

enum TokenType { COMMENT };

void *tree_sitter_yuhwa_external_scanner_create(void) { return NULL; }
void tree_sitter_yuhwa_external_scanner_destroy(void *payload) { (void)payload; }
unsigned tree_sitter_yuhwa_external_scanner_serialize(void *payload, char *buffer) {
  (void)payload;
  (void)buffer;
  return 0;
}
void tree_sitter_yuhwa_external_scanner_deserialize(void *payload, const char *buffer, unsigned length) {
  (void)payload;
  (void)buffer;
  (void)length;
}

bool tree_sitter_yuhwa_external_scanner_scan(void *payload, TSLexer *lexer, const bool *valid_symbols) {
  (void)payload;
  if (!valid_symbols[COMMENT]) return false;
  bool spaced = lexer->get_column(lexer) == 0;
  while (lexer->lookahead == ' ' || lexer->lookahead == '\t' || lexer->lookahead == '\r') {
    lexer->advance(lexer, true);
    spaced = true;
  }
  if (!spaced || lexer->lookahead != '/') return false;
  lexer->advance(lexer, false);
  if (lexer->lookahead != '/') return false;
  while (lexer->lookahead != '\n' && !lexer->eof(lexer)) lexer->advance(lexer, false);
  lexer->result_symbol = COMMENT;
  return true;
}
