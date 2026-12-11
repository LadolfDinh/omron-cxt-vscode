'use strict';
/* Du lieu gui cho webview ladder (JSON thuan, khong co tham chieu vong). */
function webModel(model, file, opts) {
  opts = opts || {};
  return {
    file: file,
    header: model.header,
    sections: model.sections.map((s) => ({
      id: s.id, n: s.name, o: s.owner, fb: s.fb, l: s.headLine,
      r: s.rungs.filter((r) => !r.empty).map((r) => ({
        id: r.id, i: r.index, c: r.com, l: r.headLine,
        ins: model.ladderInstrs(r, { derived: opts.derived !== false }),
      })),
    })).filter((s) => s.r.length),
  };
}

module.exports = { webModel };
