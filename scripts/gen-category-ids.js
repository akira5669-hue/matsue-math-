// app.js の CATEGORIES(算数・数学) と SCIENCE_CATEGORIES(理科) の単元IDを lib/categoryIds.js に書き出す。
// 単元を追加したら node scripts/gen-category-ids.js を実行する(サーバーで「算数・数学の黒帯」を数えるのに使う。🕹️ユルユルUFOキャッチャー)。
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
function ids_(startMark, endMark) {
  const a = src.indexOf(startMark), b = src.indexOf(endMark, a);
  if (a < 0 || b < 0) throw new Error('not found: ' + startMark);
  return Array.from(new Set((src.slice(a, b).match(/\{\s*id:\s*'([A-Za-z0-9_]+)'/g) || []).map((m) => m.match(/'([^']+)'/)[1])));
}
const math = ids_('const CATEGORIES = [', '\n  ];');
const science = ids_('const SCIENCE_CATEGORIES = [', '\n  ];');
const out = '// scripts/gen-category-ids.js で app.js から自動で作ったファイル。手で直さない。\n'
  + 'const MATH_CATEGORY_IDS = ' + JSON.stringify(math) + ';\n'
  + 'const SCIENCE_CATEGORY_IDS = ' + JSON.stringify(science) + ';\n'
  + 'module.exports = { MATH_CATEGORY_IDS, SCIENCE_CATEGORY_IDS };\n';
fs.writeFileSync(path.join(__dirname, '..', 'lib', 'categoryIds.js'), out);
console.log('算数・数学 ' + math.length + '単元、理科 ' + science.length + '単元');
