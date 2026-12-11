'use strict';
/*
 * Sinh syntaxes/cxt.tmLanguage.json. Chay: node syntaxes/gen-grammar.js
 * Regex viet bang String.raw de khoi escape 2 lan.
 */
const fs = require('fs');
const path = require('path');
const r = String.raw;

const MARK = r`\$\?St\$Bk\?_#\[`;
const END_OP = r`(?=\s|$)`;
const PFX = r`([@%!]*)`;
const FN = r`(\(\d+\))?`;

const TIMERS = 'TIM|TIMX|TIMH|TIMHX|TMHH|TMHHX|TTIM|TTIMX|TIML|TIMLX|TIMU|TIMUX|TMUH|TMUHX|CNT|CNTX|CNTR|CNTRX';

// Mot khoi literal $?St$Bk?_#[N] ... $?St$Bk?_#[N] bat dau ngay sau dong "KEY:=".
function literalBlock(keys, contentName, inner) {
  return {
    begin: r`^\s*(${keys})(:=)\s*$`,
    beginCaptures: { 1: { name: 'entity.other.attribute-name.cxt' }, 2: { name: 'punctuation.separator.key-value.cxt' } },
    end: r`(?<=\])`,
    patterns: [{
      begin: r`^(${MARK}(\d+)\])`,
      beginCaptures: { 1: { name: 'comment.block.marker.cxt' } },
      end: r`(${MARK}\2\])`,
      endCaptures: { 1: { name: 'comment.block.marker.cxt' } },
      contentName,
      patterns: inner,
    }],
  };
}

const operand = {
  patterns: [
    { match: r`(?<=\s)(TR\d+)${END_OP}`, name: 'variable.language.tr.cxt' },
    { match: r`(?<=\s)([@*]?)(W\d+(?:\.\d+)?)${END_OP}`, captures: { 1: { name: 'keyword.operator.indirect.cxt' }, 2: { name: 'variable.other.work.cxt' } } },
    { match: r`(?<=\s)([@*]?)(H\d+(?:\.\d+)?)${END_OP}`, captures: { 1: { name: 'keyword.operator.indirect.cxt' }, 2: { name: 'variable.other.constant.holding.cxt' } } },
    { match: r`(?<=\s)([@*]?)(D\d+|E\d*_\d+)${END_OP}`, captures: { 1: { name: 'keyword.operator.indirect.cxt' }, 2: { name: 'entity.name.type.dm.cxt' } } },
    { match: r`(?<=\s)([@*]?)(A\d+(?:\.\d+)?)${END_OP}`, captures: { 1: { name: 'keyword.operator.indirect.cxt' }, 2: { name: 'variable.other.aux.cxt' } } },
    { match: r`(?<=\s)([TC]\d+)${END_OP}`, name: 'entity.name.tag.timer.cxt' },
    { match: r`(?<=\s)(#[0-9A-Fa-f]+)${END_OP}`, name: 'constant.numeric.hex.cxt' },
    { match: r`(?<=\s)([&+-]\d+)${END_OP}`, name: 'constant.numeric.decimal.cxt' },
    { match: r`(?<=\s)(\d+(?:\.\d+)?)${END_OP}`, name: 'string.other.io.cxt' },
    { match: r`(?<=\s)(P_\w+)${END_OP}`, name: 'variable.language.flag.cxt' },
    { match: r`(?<=\s)([A-Za-z_]\S*)${END_OP}`, name: 'variable.other.symbol.cxt' },
  ],
};

const mnemonic = {
  patterns: [
    { match: r`^\s*'.*$`, name: 'comment.line.quote.cxt' },
    {
      match: r`^\s*${PFX}((?:LD|AND|OR)(?:=|<>|<=|>=|<|>)(?:L|S|SL|D|DL)?)${FN}${END_OP}`,
      captures: { 1: { name: 'keyword.operator.prefix.cxt' }, 2: { name: 'keyword.control.compare.cxt' }, 3: { name: 'comment.fncode.cxt' } },
    },
    {
      match: r`^\s*${PFX}(LD|LDNOT|AND|ANDNOT|OR|ORNOT)${END_OP}`,
      captures: { 1: { name: 'keyword.operator.prefix.cxt' }, 2: { name: 'keyword.control.contact.cxt' } },
    },
    { match: r`^\s*(ANDLD|ORLD)${END_OP}`, captures: { 1: { name: 'keyword.control.block.cxt' } } },
    {
      match: r`^\s*${PFX}(OUT|OUTNOT|SET|RSET|KEEP|DIFU|DIFD)${FN}${END_OP}`,
      captures: { 1: { name: 'keyword.operator.prefix.cxt' }, 2: { name: 'entity.name.function.output.cxt' }, 3: { name: 'comment.fncode.cxt' } },
    },
    {
      match: r`^\s*${PFX}(${TIMERS})${FN}\s+(\d+)${END_OP}`,
      captures: { 1: { name: 'keyword.operator.prefix.cxt' }, 2: { name: 'storage.type.timer.cxt' }, 3: { name: 'comment.fncode.cxt' }, 4: { name: 'entity.name.tag.timer.cxt' } },
    },
    {
      match: r`^\s*${PFX}(${TIMERS})${FN}${END_OP}`,
      captures: { 1: { name: 'keyword.operator.prefix.cxt' }, 2: { name: 'storage.type.timer.cxt' }, 3: { name: 'comment.fncode.cxt' } },
    },
    {
      match: r`^\s*${PFX}(END|IL|ILC|MILH|MILR|MILC|JMP|JME|CJP|CJPN|SBS|SBN|RET|FOR|NEXT|BREAK|FAL|FALS)${FN}${END_OP}`,
      captures: { 1: { name: 'keyword.operator.prefix.cxt' }, 2: { name: 'keyword.control.flow.cxt' }, 3: { name: 'comment.fncode.cxt' } },
    },
    {
      match: r`^\s*${PFX}([^\s(]+)${FN}${END_OP}`,
      captures: { 1: { name: 'keyword.operator.prefix.cxt' }, 2: { name: 'support.function.instruction.cxt' }, 3: { name: 'comment.fncode.cxt' } },
    },
    { include: '#operand' },
  ],
};

const value = {
  patterns: [
    { match: r`"[^"]*"`, name: 'string.quoted.double.cxt' },
    { match: r`\b(true|false|TRUE|FALSE)\b`, name: 'constant.language.boolean.cxt' },
    { match: r`-?\b\d+\b`, name: 'constant.numeric.cxt' },
  ],
};

// Dong symbol: ten,dia_chi,kieu,...,chu_thich;
const symbolLine = {
  match: r`^\s*([^,;"]*),([^,;"]*),([A-Za-z_]*)((?:,[^,";]*)*?),("[^"]*"|[^,";]*);\s*$`,
  captures: {
    1: { name: 'variable.other.symbol.cxt' },
    2: { patterns: [{ match: r`.+`, name: 'string.other.address.cxt' }] },
    3: { name: 'support.type.cxt' },
    4: { name: 'comment.line.fields.cxt' },
    5: { name: 'comment.line.symbol.cxt' },
  },
};

const literalGeneric = {
  begin: r`(${MARK}(\d+)\])`,
  beginCaptures: { 1: { name: 'comment.block.marker.cxt' } },
  end: r`(${MARK}\2\])`,
  endCaptures: { 1: { name: 'comment.block.marker.cxt' } },
  contentName: 'string.unquoted.literal.cxt',
};

const grammar = {
  $schema: 'https://raw.githubusercontent.com/martinring/tmlanguage/master/tmlanguage.json',
  name: 'Omron CX-Programmer Text',
  scopeName: 'source.cxt',
  fileTypes: ['cxt'],
  patterns: [
    { include: '#sl' },
    { include: '#comment-literal' },
    { include: '#data-literal' },
    { include: '#list' },
    { include: '#literal' },
    { include: '#structure' },
  ],
  repository: {
    sl: literalBlock('SL', 'meta.embedded.block.mnemonic.cxt', [{ include: '#mnemonic' }]),
    'comment-literal': literalBlock('Com|Comment|Cmt', 'comment.block.rung.cxt', []),
    'data-literal': literalBlock('Data', 'comment.block.hexdata.cxt', []),
    literal: literalGeneric,
    list: {
      begin: r`^\s*(BEGIN_LIST_\$#\[\d+\])\s*$`,
      beginCaptures: { 1: { name: 'keyword.other.list.cxt' } },
      end: r`^\s*(END_LIST_\$#\[\d+\];)`,
      endCaptures: { 1: { name: 'keyword.other.list.cxt' } },
      patterns: [{ include: '#literal' }, symbolLine],
    },
    structure: {
      patterns: [
        {
          match: r`^\s*(SecName)(:=)(".*")(;)`,
          captures: { 1: { name: 'entity.other.attribute-name.cxt' }, 2: { name: 'punctuation.separator.key-value.cxt' }, 3: { name: 'entity.name.section.cxt markup.heading.cxt' } },
        },
        {
          match: r`^\s*(Com)(:=)(".*")(;)`,
          captures: { 1: { name: 'entity.other.attribute-name.cxt' }, 2: { name: 'punctuation.separator.key-value.cxt' }, 3: { name: 'comment.line.rung.cxt' } },
        },
        {
          match: r`^\s*(Name|Comment)(:=)(".*")(;)`,
          captures: { 1: { name: 'entity.other.attribute-name.cxt' }, 2: { name: 'punctuation.separator.key-value.cxt' }, 3: { name: 'entity.name.type.cxt' } },
        },
        {
          match: r`^\s*(R\[\d+\])(:=)\s*$`,
          captures: { 1: { name: 'entity.name.function.rung.cxt' }, 2: { name: 'punctuation.separator.key-value.cxt' } },
        },
        {
          match: r`^\s*(Sec\[\d+\])(:=)\s*$`,
          captures: { 1: { name: 'entity.name.section.cxt markup.heading.cxt' }, 2: { name: 'punctuation.separator.key-value.cxt' } },
        },
        {
          match: r`^\s*([A-Za-z_]\w*(?:\[\d+\])?)(:=)\s*$`,
          captures: { 1: { name: 'entity.name.tag.block.cxt' }, 2: { name: 'punctuation.separator.key-value.cxt' } },
        },
        { match: r`^\s*(BEGIN|END;)\s*$`, captures: { 1: { name: 'keyword.other.block.cxt' } } },
        {
          match: r`^\s*(\[\d+\])(:=)(.*)(;)\s*$`,
          captures: { 1: { name: 'entity.other.attribute-name.cxt' }, 2: { name: 'punctuation.separator.key-value.cxt' }, 3: { name: 'string.quoted.element.cxt' } },
        },
        {
          match: r`^\s*([A-Za-z_]\w*(?:\[\d+\])?)(:=)(.*)(;)\s*$`,
          captures: { 1: { name: 'entity.other.attribute-name.cxt' }, 2: { name: 'punctuation.separator.key-value.cxt' }, 3: { patterns: [{ include: '#value' }] } },
        },
      ],
    },
    mnemonic,
    operand,
    value,
  },
};

const out = path.join(__dirname, 'cxt.tmLanguage.json');
fs.writeFileSync(out, JSON.stringify(grammar, null, 2) + '\n');
console.log('Da ghi ' + out);
