# Omron CX-Programmer Text (.cxt) cho VS Code

Extension giúp đọc file `.cxt` (CX-Programmer 9.75 xuất text, PLC Omron CP2E) trong VS Code. Extension chỉ hỗ trợ đọc và tra cứu, không biên dịch. Muốn nạp PLC vẫn phải import vào CX-Programmer và Compile (F7).

## Tính năng

| Tính năng | Cách dùng |
|---|---|
| Tô màu | Mnemonic trong `SL`: tiếp điểm, ngõ ra, timer, so sánh, lệnh hàm; địa chỉ I/O, W, H, D, T/C; hằng `#`/`&`. Chú thích rung, tên section, bảng symbol. |
| Outline / breadcrumb / sticky scroll | Chương trình → Section → Rung (`R5  <chú thích rung>  → địa chỉ được ghi`). `Ctrl+Shift+O` để nhảy tới rung theo chú thích. |
| Chú thích cuối dòng | `LD 0.00  // IN dung khan cap -> W0.00`. Nếu bit W chỉ có symbol tự sinh, chú thích lấy từ rung ghi bit đó (có dấu `↳`). |
| Hover | Rê chuột lên địa chỉ để xem symbol, chú thích, các lệnh **ghi** (bấm để nhảy tới) và số lần **đọc**. Rê lên lệnh để xem mô tả lệnh. Rê lên `#20` sau `TIM` để xem đổi ra giây. Rê lên địa chỉ nằm trong chú thích cũng có thông tin. |
| Tìm nơi ghi | `F12` (hoặc Ctrl+click) trên một bit sẽ nhảy tới lệnh OUT/SET/KEEP/MOV… ghi nó. Nếu không có lệnh nào ghi thì nhảy tới bảng symbol. |
| Tìm mọi chỗ dùng | `Shift+F12`. Khi đặt con trỏ lên địa chỉ, các chỗ ghi và chỗ đọc được tô sáng bằng hai màu khác nhau. |
| Ladder | `Ctrl+K V` hoặc nút ⌁ trên thanh tiêu đề editor, hoặc CodeLens "Ladder" trên mỗi rung. Ladder tự cuộn theo con trỏ. Bấm vào phần tử để nhảy về dòng mnemonic. Có lọc theo địa chỉ/chú thích và phóng to/thu nhỏ. |
| Gập code | Khối `BEGIN/END`, chuỗi `$?St$Bk?`, list. Dữ liệu hex của PLC và phần nội bộ Function Block tự gập khi mở file. |
| Làm gọn | Vạch phân cách giữa các rung và section. Các dòng thủ tục (`Flags`, `AtchCmts`, `BEGIN/END`…) bị làm mờ. |
| Kiểm tra | Khi mở/lưu file, extension chạy `.claude/tools/cxt_tool.py check` và hiện lỗi/cảnh báo trong tab Problems. |
| Giữ định dạng khi Lưu | VS Code luôn đổi toàn bộ line ending khi lưu. Sau mỗi lần Lưu, extension chạy `cxt_tool.py fix-eol` để trả SL về LF và các chỗ khác về CRLF như CX-Programmer xuất. |
| Bảo vệ bản gốc | File trong `00_original/`, `01_origin/`, `00Basic/`, `out_sourece/` mở ở chế độ chỉ đọc. |

`cxt_tool.py` không có trong repo này. Nếu không tìm thấy nó thì hai mục **Kiểm tra** và **Giữ định dạng khi Lưu** tự tắt, các tính năng còn lại vẫn chạy. Khi đó đừng Lưu file `.cxt` trong VS Code nếu cần giữ nguyên line ending gốc.

## Bản vẽ ladder

Bản vẽ được dựng lại từ mnemonic (máy stack giống CPU Omron: `LD/AND/OR/ANDLD/ORLD`, `OUT TRn`/`LD TRn`, nhánh ngõ ra, `KEEP`/`CNT` hai ngõ vào, rung gọi FB). Nó không phải bản vẽ của CX-Programmer, nên vị trí phần tử có thể khác, nhưng logic phải giống.

Logic đã được kiểm chứng tự động: cả 16.080 rung trong 83 file `.cxt` thật đều vẽ được, và mỗi ngõ ra của bản vẽ cho cùng giá trị với mnemonic trên mọi tổ hợp đầu vào (`node test/run_tests.js`). Rung nào gặp mẫu chưa hỗ trợ sẽ hiện mnemonic kèm chú thích thay cho hình.

Một chỗ có thể khác thứ tự so với CX-Programmer: khi một nhánh song song có điểm rẽ mang ngõ ra con (ví dụ `... OUT X | LD Y | ORLD`), nhánh đó được đặt xuống dưới cùng. Như vậy đường xuống các ngõ ra con không cắt qua nhánh khác. OR không phụ thuộc thứ tự nên logic không đổi.

## Cài đặt

```
python build_vsix.py
code --install-extension omron-cxt-0.1.1.vsix --force
```
Sau đó chạy `Developer: Reload Window`.

## Cấu hình chính (`cxt.*`)

`inlayHints.enabled`, `inlayHints.derived`, `codeLens.enabled`, `decorations.enabled`, `decorations.dimOpacity`, `check.enabled`, `fixEolOnSave`, `pythonPath`, `ladder.syncCursor`, `ladder.comments`, `readonlyOriginals`, `originalFolders`.

Các mặc định riêng cho `[cxt]`: bật `files.autoGuessEncoding` để file GBK tiếng Trung mở đúng; tắt `trimTrailingWhitespace` và `insertFinalNewline`; gập dữ liệu hex khi mở; sticky scroll theo outline.

## Phát triển

- `lib/cxt.js`: parser (khối, literal, rung, bảng symbol, chỉ mục đọc/ghi), không phụ thuộc vscode.
- `lib/ladder.js`: dựng ladder từ mnemonic và vẽ SVG, dùng chung cho Node và webview.
- `syntaxes/gen-grammar.js`: sinh `cxt.tmLanguage.json`. Không sửa file JSON bằng tay.
- Test:
  - `node test/run_tests.js THƯ_MỤC`: parser và tương đương logic ladder/mnemonic.
  - `node test/smoke_extension.js FILE.cxt`: chạy các provider với API giả lập.
  - `node test/tokenize.js TM_DIR FILE.cxt`: chạy grammar bằng engine TextMate của VS Code.
  - `node test/preview.js FILE.cxt out.html [lọc]`: xem thử webview ladder trong trình duyệt.
