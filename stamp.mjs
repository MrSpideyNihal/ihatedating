// Run before every Pages deploy: gives the CSS/JS links a new ?v= so browsers can't keep
// old copies (the ihatedating.app zone tells browsers to cache them for hours).
import { readFileSync, writeFileSync } from 'node:fs';
const v = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
const files = ['public/index.html', 'public/app.js', 'public/terms.html', 'public/refund.html', 'public/privacy.html'];
for (const f of files) {
  const s = readFileSync(f, 'utf8').replace(/((?:styles|go|app|deck|sponsors|nickname)\.(?:css|js))\?v=[\w]+/g, `$1?v=${v}`);
  writeFileSync(f, s);
}
console.log('asset version', v);
