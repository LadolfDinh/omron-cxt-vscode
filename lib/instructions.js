'use strict';
/* Mo ta lenh Omron CP2E (CX-Programmer) va co he thong, dung cho hover. */
const ladder = require('./ladder');

const INSTR = {
  LD: ['Tiếp điểm thường mở (NO), bắt đầu một khối logic mới.', 'LD bit'],
  LDNOT: ['Tiếp điểm thường đóng (NC), bắt đầu một khối logic mới.', 'LDNOT bit'],
  AND: ['Nối tiếp tiếp điểm NO vào điều kiện hiện tại.', 'AND bit'],
  ANDNOT: ['Nối tiếp tiếp điểm NC vào điều kiện hiện tại.', 'ANDNOT bit'],
  OR: ['Mắc song song tiếp điểm NO với khối hiện tại.', 'OR bit'],
  ORNOT: ['Mắc song song tiếp điểm NC với khối hiện tại.', 'ORNOT bit'],
  ANDLD: ['Nối tiếp hai khối logic gần nhất (khối trước AND khối sau).', 'ANDLD'],
  ORLD: ['Mắc song song hai khối logic gần nhất.', 'ORLD'],
  OUT: ['Cuộn dây: bit = điều kiện hiện tại. `OUT TRn` lưu điểm rẽ nhánh, `LD TRn` lấy lại.', 'OUT bit'],
  OUTNOT: ['Cuộn dây đảo: bit = NOT điều kiện.', 'OUTNOT bit'],
  SET: ['Bật bit và giữ ON khi điều kiện ON.', 'SET bit'],
  RSET: ['Tắt bit khi điều kiện ON.', 'RSET bit'],
  KEEP: ['Rơ-le chốt. Khối thứ nhất = SET, khối thứ hai = RESET (RESET ưu tiên). Giữ trạng thái khi nằm trong vùng IL tắt.', 'KEEP(011) bit'],
  DIFU: ['ON đúng 1 chu kỳ quét khi điều kiện chuyển OFF→ON (sườn lên).', 'DIFU(013) bit'],
  DIFD: ['ON đúng 1 chu kỳ quét khi điều kiện chuyển ON→OFF (sườn xuống).', 'DIFD(014) bit'],
  TIM: ['Timer trễ ON, đơn vị 0.1 s, SV dạng BCD. Điều kiện OFF thì reset. Cờ `Tn` ON khi đếm xong.', 'TIM N SV'],
  TIMX: ['Timer trễ ON 0.1 s, SV nhị phân.', 'TIMX(550) N SV'],
  TIMH: ['Timer tốc độ cao, đơn vị 0.01 s.', 'TIMH(015) N SV'],
  TIMHX: ['Timer tốc độ cao 0.01 s, SV nhị phân.', 'TIMHX(551) N SV'],
  TMHH: ['Timer 1 ms.', 'TMHH(540) N SV'],
  TMHHX: ['Timer 1 ms, SV nhị phân.', 'TMHHX(552) N SV'],
  TTIM: ['Timer tích lũy 0.1 s. Khối 1 = ngõ vào tính giờ, khối 2 = reset.', 'TTIM(087) N SV'],
  TTIMX: ['Timer tích lũy 0.1 s, SV nhị phân.', 'TTIMX(555) N SV'],
  CNT: ['Bộ đếm lùi. Khối 1 = xung đếm, khối 2 = reset. Cờ `Cn` ON khi PV về 0.', 'CNT N SV'],
  CNTX: ['Bộ đếm lùi, SV nhị phân.', 'CNTX(546) N SV'],
  CNTR: ['Bộ đếm thuận nghịch. Khối 1 tăng, khối 2 giảm, khối 3 reset.', 'CNTR(012) N SV'],
  MOV: ['Chép 1 word: D = S.', 'MOV(021) S D'],
  MOVL: ['Chép 2 word (32 bit): D+1,D = S+1,S.', 'MOVL(498) S D'],
  MOVB: ['Chép 1 bit theo word điều khiển C.', 'MOVB(082) S C D'],
  MOVD: ['Chép digit (4 bit) theo word điều khiển C.', 'MOVD(083) S C D'],
  XFER: ['Chép khối N word từ S sang D.', 'XFER(070) N S D'],
  BSET: ['Ghi S vào dải word St..E.', 'BSET(071) S St E'],
  '++': ['Tăng nhị phân: D = D + 1. Có `@` thì chỉ tăng ở sườn lên của điều kiện.', '++(590) D'],
  '--': ['Giảm nhị phân: D = D − 1.', '--(592) D'],
  '++L': ['Tăng nhị phân 32 bit.', '++L(591) D'],
  '--L': ['Giảm nhị phân 32 bit.', '--L(593) D'],
  '++B': ['Tăng BCD.', '++B(594) D'],
  '--B': ['Giảm BCD.', '--B(596) D'],
  '+': ['Cộng nhị phân có dấu: D = S1 + S2.', '+(400) S1 S2 D'],
  '+L': ['Cộng nhị phân có dấu 32 bit.', '+L(401) S1 S2 D'],
  '-': ['Trừ nhị phân có dấu: D = S1 − S2.', '-(410) S1 S2 D'],
  '-L': ['Trừ nhị phân có dấu 32 bit.', '-L(411) S1 S2 D'],
  '*': ['Nhân nhị phân có dấu: D+1,D = S1 × S2.', '*(420) S1 S2 D'],
  '/': ['Chia nhị phân có dấu: D = thương, D+1 = số dư.', '/(430) S1 S2 D'],
  '+B': ['Cộng BCD.', '+B(404) S1 S2 D'],
  '-B': ['Trừ BCD.', '-B(414) S1 S2 D'],
  BIN: ['Đổi BCD sang nhị phân.', 'BIN(023) S D'],
  BCD: ['Đổi nhị phân sang BCD.', 'BCD(024) S D'],
  ANDW: ['AND từng bit hai word: D = S1 AND S2.', 'ANDW(034) S1 S2 D'],
  ORW: ['OR từng bit hai word: D = S1 OR S2.', 'ORW(035) S1 S2 D'],
  XORW: ['XOR từng bit hai word.', 'XORW(036) S1 S2 D'],
  COM: ['Đảo tất cả bit của word.', 'COM(029) D'],
  CMP: ['So sánh S1 với S2 và đặt cờ P_EQ / P_GT / P_LT.', 'CMP(020) S1 S2'],
  CMPL: ['So sánh 32 bit, đặt cờ.', 'CMPL(060) S1 S2'],
  INC: ['Tăng BCD 1 đơn vị.', 'INC(038) D'],
  DEC: ['Giảm BCD 1 đơn vị.', 'DEC(039) D'],
  SFT: ['Thanh ghi dịch. Khối 1 = dữ liệu vào, khối 2 = xung dịch, khối 3 = reset.', 'SFT(010) St E'],
  IL: ['Bắt đầu vùng khóa liên động. Khi điều kiện OFF: OUT trong vùng bị tắt, timer bị reset, còn KEEP/SET/bộ đếm giữ nguyên.', 'IL(002)'],
  ILC: ['Kết thúc vùng khóa liên động IL.', 'ILC(003)'],
  JMP: ['Nhảy tới JME cùng số khi điều kiện OFF.', 'JMP(004) N'],
  JME: ['Đích của lệnh nhảy JMP.', 'JME(005) N'],
  END: ['Kết thúc chương trình. Các lệnh sau END không được thực hiện.', 'END(001)'],
  SBS: ['Gọi chương trình con N.', 'SBS(091) N'],
  SBN: ['Bắt đầu chương trình con N.', 'SBN(092) N'],
  RET: ['Kết thúc chương trình con.', 'RET(093)'],
  FAL: ['Báo lỗi không dừng PLC.', 'FAL(006) N S'],
  FALS: ['Báo lỗi nghiêm trọng và DỪNG PLC.', 'FALS(007) N S'],
  NOT: ['Đảo điều kiện thực thi.', 'NOT(520)'],
  UP: ['Điều kiện ON 1 chu kỳ ở sườn lên.', 'UP(521)'],
  DOWN: ['Điều kiện ON 1 chu kỳ ở sườn xuống.', 'DOWN(522)'],
};

const CMP_NAME = { '=': 'bằng', '<>': 'khác', '<': 'nhỏ hơn', '<=': 'nhỏ hơn hoặc bằng', '>': 'lớn hơn', '>=': 'lớn hơn hoặc bằng' };
const CMP_SUFFIX = { '': '16 bit không dấu', L: '32 bit không dấu', S: '16 bit có dấu', SL: '32 bit có dấu' };

const PREFIX = {
  '@': 'Vi phân lên (`@`): với tiếp điểm thì ON 1 chu kỳ khi bit chuyển OFF→ON; với lệnh thì chỉ thực hiện 1 lần khi điều kiện chuyển OFF→ON.',
  '%': 'Vi phân xuống (`%`): với tiếp điểm thì ON 1 chu kỳ khi bit chuyển ON→OFF; với lệnh thì chỉ thực hiện khi điều kiện chuyển ON→OFF.',
  '!': 'Làm tươi tức thời (`!`): đọc/ghi I/O thật ngay khi thực hiện lệnh.',
};

const SYSFLAGS = {
  P_On: 'Cờ luôn ON',
  P_Off: 'Cờ luôn OFF',
  P_First_Cycle: 'ON trong chu kỳ quét đầu tiên sau khi PLC chuyển sang RUN',
  P_First_Cycle_Task: 'ON trong chu kỳ đầu tiên của task',
  P_0_02s: 'Xung nhịp chu kỳ 0.02 s',
  P_0_1s: 'Xung nhịp chu kỳ 0.1 s',
  P_0_2s: 'Xung nhịp chu kỳ 0.2 s',
  P_1s: 'Xung nhịp chu kỳ 1 s',
  P_1min: 'Xung nhịp chu kỳ 1 phút',
  P_CY: 'Cờ nhớ (carry)',
  P_EQ: 'Cờ bằng (sau lệnh so sánh)',
  P_NE: 'Cờ khác',
  P_GT: 'Cờ lớn hơn',
  P_GE: 'Cờ lớn hơn hoặc bằng',
  P_LT: 'Cờ nhỏ hơn',
  P_LE: 'Cờ nhỏ hơn hoặc bằng',
  P_N: 'Cờ âm',
  P_OF: 'Cờ tràn',
  P_UF: 'Cờ tràn dưới',
  P_ER: 'Cờ lỗi lệnh',
  P_AER: 'Cờ lỗi truy cập vùng nhớ',
  P_Cycle_Time_Error: 'Lỗi thời gian chu kỳ',
  P_Low_Battery: 'Pin yếu',
};

const TIMER_UNIT = { TIM: 0.1, TIMX: 0.1, TIMH: 0.01, TIMHX: 0.01, TMHH: 0.001, TMHHX: 0.001, TTIM: 0.1, TTIMX: 0.1 };

function instrDoc(mnem) {
  const pm = ladder.parseMnem(mnem);
  const out = [];
  let head = '**' + mnem + '**';
  const cm = /^(LD|AND|OR)(=|<>|<=|>=|<|>)(L|S|SL|D|DL)?$/.exec(pm.base);
  if (cm) {
    out.push(head + ': tiếp điểm so sánh (' + (cm[1] === 'LD' ? 'bắt đầu khối' : cm[1] === 'AND' ? 'nối tiếp' : 'song song') + ')');
    out.push('ON khi S1 ' + CMP_NAME[cm[2]] + ' S2, so sánh ' + (CMP_SUFFIX[cm[3] || ''] || cm[3]) + '.');
    out.push('`' + cm[1] + cm[2] + (cm[3] || '') + '(' + pm.fn + ') S1 S2`');
  } else {
    const d = INSTR[pm.base];
    if (d) {
      out.push(head + ': ' + d[0]);
      out.push('`' + d[1] + '`');
    } else {
      out.push(head + (pm.fn ? ' (mã lệnh ' + pm.fn + ')' : ''));
      out.push('Chưa có mô tả trong extension. Tra *CP2E Instructions Reference Manual*.');
    }
  }
  for (const ch of pm.prefix) if (PREFIX[ch]) out.push(PREFIX[ch]);
  return out.join('\n\n');
}

/** Mo ta hang so (#, &, +/-) theo ngu canh lenh. j = chi so toan hang. */
function constDoc(text, base, j) {
  let m = /^#([0-9A-Fa-f]+)$/.exec(text);
  if (m) {
    const hex = parseInt(m[1], 16);
    const isBcd = /^[0-9]+$/.test(m[1]);
    if (j === 1 && TIMER_UNIT[base] !== undefined) {
      const binary = /X$/.test(base);
      const n = binary ? hex : (isBcd ? parseInt(m[1], 10) : NaN);
      if (!isNaN(n)) {
        const s = +(n * TIMER_UNIT[base]).toFixed(3);
        return { short: s + ' s', long: '`' + text + '` = ' + n + ' × ' + TIMER_UNIT[base] + ' s = **' + s + ' s**' + (binary ? ' (SV nhị phân)' : ' (SV BCD)') };
      }
    }
    if (j === 1 && (base === 'CNT' || base === 'CNTR')) {
      const n = isBcd ? parseInt(m[1], 10) : NaN;
      if (!isNaN(n)) return { short: n + ' lần', long: '`' + text + '` = đếm **' + n + '** lần (SV BCD)' };
    }
    let long = '`' + text + '`: hằng hex = **' + hex + '** thập phân';
    if (isBcd && m[1].length > 1 && parseInt(m[1], 10) !== hex) long += '; nếu là BCD thì = ' + parseInt(m[1], 10);
    return { short: '', long: long };
  }
  m = /^&(\d+)$/.exec(text);
  if (m) {
    const n = parseInt(m[1], 10);
    return { short: '', long: '`' + text + '`: hằng thập phân = **' + n + '** (hex #' + n.toString(16).toUpperCase() + ')' };
  }
  m = /^([+-]\d+)$/.exec(text);
  if (m) return { short: '', long: '`' + text + '`: hằng thập phân có dấu = **' + parseInt(m[1], 10) + '**' };
  return null;
}

module.exports = { instrDoc, constDoc, SYSFLAGS, TIMER_UNIT };
