// 极简 cron 匹配：分 时 日 月 周，支持 * , - /。无外部依赖。
function parseField(spec, min, max) {
  const vals = new Set();
  for (const part of String(spec).split(",")) {
    const m = part.trim().match(/^(\*|\d{1,2})(?:-(\d{1,2}))?(?:\/(\d{1,2}))?$/);
    if (!m) continue;
    let start = m[1] === "*" ? min : +m[1];
    let end = m[2] ? +m[2] : (m[1] === "*" ? max : start);
    const step = m[3] ? +m[3] : 1;
    for (let v = start; v <= end; v += step) if (v >= min && v <= max) vals.add(v);
  }
  return vals;
}
function matchCron(cron, date) {
  const f = String(cron).trim().split(/\s+/);
  if (f.length !== 5) return false;
  const [mi, hi, dom, mo, dow] = f;
  const now = { min: date.getMinutes(), hour: date.getHours(), dom: date.getDate(), mo: date.getMonth() + 1, dow: date.getDay() };
  return parseField(mi, 0, 59).has(now.min) && parseField(hi, 0, 23).has(now.hour)
    && parseField(dom, 1, 31).has(now.dom) && parseField(mo, 1, 12).has(now.mo) && parseField(dow, 0, 6).has(now.dow);
}
module.exports = { matchCron, parseField };
