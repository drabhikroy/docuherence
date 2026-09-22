// well-formed.js
// Several suites hand merged document XML to Python's parser, which is strict
// about well formedness and so a good judge from outside this codebase. The
// command is python3 on Mac and Linux but python on Windows, and the file
// path goes in as an argument so the backslashes in a Windows path are never
// read as escape sequences inside Python source.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const PYTHON = process.platform === 'win32' ? 'python' : 'python3';

export function assertWellFormedXml(xml) {
  const p = path.join(os.tmpdir(), `wf-${Date.now()}-${Math.random()}.xml`);
  fs.writeFileSync(p, xml);
  try {
    execFileSync(PYTHON, ['-c', 'import sys, xml.dom.minidom; xml.dom.minidom.parse(sys.argv[1])', p]);
  } finally {
    fs.unlinkSync(p);
  }
}
