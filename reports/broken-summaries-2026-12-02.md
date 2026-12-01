# Báo cáo summary lỗi do qwen2.5:7b (2026-12-02)

Ngày 2026-12-02, phân tích video đã chuyển từ `qwen2.5:7b` sang `qwen3.5:9b` (tắt thinking). Báo cáo này liệt kê các summary cũ bị lỗi để xử lý lại sau. **Chưa có video nào được chạy lại.**

Danh sách đầy đủ nằm trong [broken-summaries-2026-12-02.csv](broken-summaries-2026-12-02.csv). Các cột: `id, analysis_model, analysis_version, reasons, words, analysis_updated, channel, url, title`.

## Tổng quan

| Nhóm | Số video |
|---|---|
| Summary do `qwen2.5:7b` tạo | 13.106 |
| **Lỗi, cần chạy lại** | **6.193 (47%)** |
| └ Lặp từ + bị cắt cụt (`loop;truncated`) | 4.033 |
| └ Chỉ bị cắt cụt (`truncated`) | 2.153 |
| └ Lặp từ nhưng vẫn đủ mục (`loop`) | 6 |
| └ Thiếu mục và quá ngắn | 1 |

Những video này được phân tích từ 2026-07-19 đến 2026-12-01. Các kênh có nhiều video lỗi nhất:

| Kênh | Số video lỗi |
|---|---|
| Real World Police5 | 525 |
| Cop Watch | 273 |
| Rio Rancho Bodycam | 203 |
| Cops on the Hunt | 203 |
| American Investigation | 189 |

## Lỗi trông như thế nào

- **loop:** model bị kẹt và lặp một cụm từ, thường ở mục "SEARCH KEYWORDS". Ví dụ có bản in ra `legal rights advocacy, legal rights awareness, …` hàng trăm lần, có bản in ra `passive cooperation, passive resistance, …`. Đoạn lặp làm loãng kết quả tìm kiếm full-text.
- **truncated:** output chạm giới hạn 2.600 token nên mất mục 10 (Content warnings) và mục 11 (One-sentence search description). Phần lớn các trường hợp là do vòng lặp ở trên ăn hết token.

Bộ kiểm tra cũ (`is_bad_v3_summary`) không phát hiện được hai lỗi này. Nó chỉ kiểm tra 5 tiêu đề đầu, nên mọi bản trên đều được lưu là "done".

## Đã sửa trong code

Trong `nextjs-app/scripts/video-analysis-db-worker.py`:

- Model mặc định đổi thành `qwen3.5:9b`. Gọi Ollama với `think=False`, vì nếu để thinking bật thì nó ngốn hết token và không còn chỗ cho summary.
- `num_predict` tăng từ 2.600 lên 3.200.
- `is_bad_v3_summary` giờ bắt buộc có mục `ONE-SENTENCE SEARCH DESCRIPTION` và loại các bản bị lặp (`has_repetition_loop`). Bản lỗi sẽ được thử lại, không còn được lưu.
- `analysis_version` lấy theo tên model, ví dụ `v3-qwen3.5-9b-detailed`.

## Cách xử lý sau này

Worker chỉ phân tích lại những video có summary rỗng hoặc quá ngắn (`is_bad_summary`). Vì vậy các video trong CSV **sẽ không tự được làm lại**. Có 2 cách xử lý:

1. **Xoá summary để daily update tự làm lại.** Cách này giữ nguyên caption, chỉ phân tích lại:

   ```sql
   UPDATE videos
   SET summary = NULL, analysis_model = NULL, analysis_version = NULL, analysis_updated_at = NULL
   WHERE id = ANY($1::int[]);  -- $1 = danh sách id trong CSV
   ```

   Nên làm theo đợt, ví dụ 300–500 video mỗi lần. Trong lúc chờ làm lại, các video này sẽ không có summary để tìm kiếm.
2. **Chạy lại trực tiếp bằng worker,** đưa các id trong CSV vào làm task.

Ước tính thời gian: qwen3.5:9b mất khoảng 50–60 giây mỗi video trên RTX 3060. 6.193 video cần khoảng **90–100 giờ GPU**, tương đương 45–50 ngày nếu chỉ chạy trong khung daily 06:05–08:00. Nên ưu tiên các kênh đông người xem hoặc các video mới trước.

## Ngoài phạm vi: summary định dạng cũ

Có 30.888 video có summary nhưng không ghi `analysis_model`. Đây là summary từ các phiên bản cũ (v1/v2, model llama3.2:3b), có định dạng khác v3. Chúng không thuộc lỗi của qwen2.5:7b nên không có trong CSV. Nếu muốn chuẩn hoá toàn bộ sang v3, xem đây là một dự án riêng: khoảng 450+ giờ GPU.

Câu lệnh để liệt kê các video này:

```sql
SELECT id FROM videos WHERE summary IS NOT NULL AND summary <> '' AND analysis_model IS NULL;
```
