// 複数の置換を、必ず1箇所だけに当てる。合わなければ何も書かずに止まる
const fs = require('fs');
module.exports = (p, rs) => {
  let t = fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
  for (const [a, b] of rs) { const n = t.split(a).length - 1; if (n !== 1) throw new Error(`${p}: ${n}箇所 ${a.slice(0, 80)}`); t = t.replace(a, () => b); }
  fs.writeFileSync(p, t);
};
