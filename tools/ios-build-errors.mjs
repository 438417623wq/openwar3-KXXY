#!/usr/bin/env node
import { closeSync, openSync, readSync } from 'node:fs';
import { StringDecoder } from 'node:string_decoder';
import { pathToFileURL } from 'node:url';
import { stripVTControlCharacters } from 'node:util';

const limit = 8, maxLine = 8192;
const generic = 'The iOS stage reported failure, but the supplied logs contain no specific publishable diagnostic.';
// Only the source and test targets in ios/OpenWar3.xcodeproj can supply annotation properties.
const location = /(?:^(?:\.\/)?(?:ios\/)?|\/ios\/|[ (]ios\/)((?:OpenWar3(?:UI)?Tests|OpenWar3)\/(?:[\w-]+\/)*[\w-]+\.swift):([1-9]\d{0,8})(?::([1-9]\d{0,8}))?\b/;
const testLocation = /(?:^|[ (])(OpenWar3Tests\.swift):([1-9]\d{0,8})(?::([1-9]\d{0,8}))?\b/;
const assertion = /\b(XCT(?:Assert\w*|Unwrap|Fail)) failed\b/;
const command = /^(?:Error:\s*)?(?:Command failed(?: with exit code \d+)?|spawnSync)\b[:\s]*(?:(?:\/[^\s]*\/)?(ditto|tar|plutil|xcrun|pnpm|xcodebuild)\b)?/i;
const sensitive = /\b(?:authorization|bearer|basic\s+\S+|cookie|password|secret|credentials?|token|private key|gh[pousr]_\w+|github_pat_\w+|AKIA\w+|eyJ[\w.-]+)\b|(?:^|[\s'"{])[\w.-]*[A-Z_][\w.-]*["']?\s*[:=]\s*\S/;
const invocation = /(?:[\w.-]+\s*=(?!=)|\$[({\w]|%[A-Za-z_]\w*%|:\/\/|(?:^|\s)--?[a-z]|[|`;]|\b(?:export|printenv|curl|echo|pnpm|npm|swiftc|xcodebuild|ditto|plutil|tar)\s+\S+|(?:^|[\s'"(])(?:\/|[a-z]:[\\/])\S+)/i;

// Omit the whole detail rather than trying to mask individual arguments or authorization values.
function detail(text, fallback) {
  text = text?.replace(/(['"])(?:\/|[a-z]:[\\/])[^'"\r\n]*\1/gi, '[path]');
  if (!text || sensitive.test(text) || /authorization|bearer |password|secret|credential|api[_-]?key|cookie|[\w-]*token\s*:/i.test(text) || invocation.test(text)) return fallback;
  return text.length > 320 ? text.slice(0, 319) + '…' : text;
}

function diagnostic(raw) {
  // Drop terminal strings (also an unterminated one at the prefix limit), then CSI colours.
  const prefix = raw.slice(0, maxLine).replace(/(?:\x1b[\]P^_X]|[\x90\x98\x9d-\x9f]).*?(?:\x07|\x1b\\|\x9c|$)/gs, '');
  const s = stripVTControlCharacters(prefix).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').trim();
  // release-ios.mjs also emits XCTest: error: <identifier>: <failureText> from xcresulttool.
  const xc = /^XCTest:\s*error:\s*/i.exec(s);
  const text = xc ? s.slice(xc[0].length) : s;
  const test = text.match(/\b(test[A-Za-z0-9_]+)(?:\(\))?(?=[\]'":\s]|$)/)?.[1];
  const at = (xc || /^(?:[A-Z]:[\\/]|\/|(?:\.\/)?ios\/|(?:OpenWar3(?:UI)?Tests|OpenWar3)[/.])/i.test(s)) &&
    (location.exec(text.replaceAll('\\', '/')) ?? testLocation.exec(text));
  const after = at ? text.slice(at.index + at[0].length).replace(/^:\s*/, '') : text;
  const error = /^(?:fatal )?error:\s*(.+)/i.exec(after);
  const check = assertion.exec(xc ? text : after);
  if ((at && (error || check)) || xc) {
    const file = at && (at[1].includes('/') ? at[1] : 'OpenWar3Tests/' + at[1]);
    const props = at ? ` file=ios/${file},line=${at[2]}${at[3] ? `,col=${at[3]}` : ''}` : '';
    // Assertion operands can be response bodies, cookies, etc.; the assertion and its source
    // line identify the check without publishing the values. An unwrap's expected type is safe.
    const type = check?.[1] === 'XCTUnwrap' && text.match(/expected non-nil value of type "([\w.?<> ,]{1,80})"/)?.[1];
    const message = check ? `${test ? test + ': ' : ''}${check[1]} failed${type ? `: expected non-nil value of type "${type}"` : ''}` :
      detail(error?.[1] ?? text, test ? `${test} failed (details omitted)` : 'Source diagnostic details omitted');
    return [at ? 0 : 1, props, message];
  }
  if (test && /^(?:Test Case\s|test\w+\s)/i.test(s) && /(?:['\]]|\))?\s+failed\b/i.test(s)) return [2, '', `XCTest: ${test} failed`];

  const stage = /^(?:(xcodebuild|iOS release):\s*(?:error:\s*)?|(?:[^:]*\/)?OpenWar3\.xcodeproj:\s*error:\s*|(?:fatal )?error:\s*)(.+)$/i.exec(s);
  const msg = stage?.[2] ?? s, cmd = command.exec(msg);
  if (cmd?.[1] && /^(?:ditto|tar|plutil|xcrun)$/i.test(cmd[1])) return [1, '', `iOS release: ${cmd[1]} failed`];
  if (cmd || /^(?:\*\*\s*(?:TEST(?: BUILD)?|BUILD|ARCHIVE) FAILED\s*\*\*|Testing failed:|The following build commands failed:|Command \w+ failed|Test Suite .* failed|(?:\S+ )?ELIFECYCLE\b|(?:emit-module|linker) command failed)/i.test(msg)) return [3, '', generic];
  if (stage) {
    const tool = stage[1] ?? 'Xcode';
    return [1, '', `${tool}: ${detail(msg.replace(/^(Unexpected file in unsigned IPA):.*/, '$1'), 'diagnostic details omitted')}`];
  }
}

// Pure: accepts one log string, or lines from any number of this run's stage logs.
export function buildErrorAnnotations(lines) {
  const groups = Array.from({ length: 4 }, () => new Set());
  for (const line of typeof lines === 'string' ? lines.split(/[\r\n]/) : lines) {
    const hit = diagnostic(line);
    if (!hit) continue;
    const [rank, props, message] = hit;
    if (groups[rank].size < limit) groups[rank].add(`::error${props}::${message.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`);
  }
  const specific = [...groups[0], ...groups[1], ...groups[2]];
  return (specific.length ? specific : [...groups[3]]).slice(0, limit);
}

// Stream only the named logs. A huge compiler invocation (even without a newline) retains
// at most one bounded prefix; its tail must never be mistaken for a fresh diagnostic.
function* stageLines(files) {
  const buf = Buffer.alloc(64 * 1024);
  for (const file of files) {
    const fd = openSync(file, 'r'), utf8 = new StringDecoder('utf8');
    try {
      let line = '', n;
      while ((n = readSync(fd, buf))) {
        const parts = utf8.write(buf.subarray(0, n)).split(/[\r\n]/);
        line += parts[0].slice(0, maxLine - line.length);
        for (let i = 1; i < parts.length; i++) { yield line; line = parts[i].slice(0, maxLine); }
      }
      yield line + utf8.end();
    } finally { closeSync(fd); }
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (!process.argv[2]) { console.error('Usage: node tools/ios-build-errors.mjs <stage log...>'); process.exitCode = 1; }
  else try { for (const annotation of buildErrorAnnotations(stageLines(process.argv.slice(2)))) console.log(annotation); }
  catch { console.error('Could not read the supplied iOS stage logs.'); process.exitCode = 1; }
}
