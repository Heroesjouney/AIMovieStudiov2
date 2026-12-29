'use strict';
const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

class PythonUnavailable extends Error {}

// Find a Python that can import the given module: explicit override, project
// virtual environments (Windows and POSIX layouts), then PATH.
function findPython(root, module) {
  const override = process.env.AIMOVIE_PYTHON;
  const candidates = override ? [override] : [];
  if (!override) {
    for (const base of [root, path.join(root,'backend')]) {
      for (const env of ['.venv','venv']) {
        for (const bin of [['Scripts','python.exe'],['bin','python']]) {
          const file = path.join(base,env,...bin);
          if (fs.existsSync(file)) candidates.push(file);
        }
      }
    }
    candidates.push('python3','python');
  }
  for (const python of candidates) {
    const probe = spawnSync(python,['-c','import '+module],{windowsHide:true,stdio:'ignore'});
    if (probe.status === 0) return python;
  }
  throw new PythonUnavailable('No Python with '+module+' found (tried '+candidates.join(', ')+
    '). Install backend/requirements.txt or set AIMOVIE_PYTHON.');
}
module.exports = {findPython, PythonUnavailable};
