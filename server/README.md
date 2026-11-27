# Source API cho VBPL

API nhỏ này đọc **trang chi tiết VBPL công khai**, xác nhận toàn văn thuộc đúng UUID rồi trả HTML và checksum cho giao diện KG. Nó dùng cùng `dist/vbpl.js` với ứng dụng. Các lệnh triển khai bên dưới là hướng dẫn; repository không có sẵn một API công khai đã được triển khai.

GitHub Pages tiếp tục phục vụ `dist/`. API cần chạy trên một máy chủ Node.js hoặc một Worker riêng; thư mục `server/` không thể chạy như backend bên trong GitHub Pages.

## Hợp đồng HTTP

```text
GET /api/source?url=<URL chi tiết VBPL đã được URL-encode>
```

Phản hồi thành công:

```json
{
  "schemaVersion": "1.0",
  "requestedUrl": "https://vbpl.vn/van-ban/chi-tiet/...--uuid",
  "sourceUrl": "https://vbpl.vn/van-ban/chi-tiet/...--uuid",
  "capturedAt": "2026-11-27T10:00:00.000Z",
  "contentType": "text/html",
  "html": "HTML gốc của trang, chưa thực thi script",
  "sha256": "SHA-256 của chuỗi html được mã hóa UTF-8",
  "transport": "lab_source_api"
}
```

Các URL và hash trong ví dụ chỉ mô tả kiểu dữ liệu. API trả giá trị thực sau mỗi lần đọc thành công. `requestedUrl` là URL đầu vào đã chuẩn hóa; `sourceUrl` là URL cuối sau các chuyển hướng được kiểm tra. `capturedAt` là thời điểm thu thập, **không phải ngày có hiệu lực pháp lý**.

Lỗi có HTTP status khác 2xx và dạng `{code, message, error: {code, message, ...}}`. Giao diện nên hiển thị `message`, giữ URL người dùng đã nhập và không đưa lỗi thành nội dung pháp luật.

## Chạy bằng Node.js

Yêu cầu Node.js 24. Mã production chỉ dùng API chuẩn và module `node:http`, không có package runtime cần cài.

```bash
node server/node.mjs
```

Mặc định API lắng nghe ở `http://127.0.0.1:8787/api/source`. Có thể thay `PORT`, `HOST` và `ALLOWED_ORIGINS` qua biến môi trường. `HOST` mặc định chỉ là loopback. Khi triển khai lên một máy chủ có reverse proxy, cấu hình HTTPS tại proxy và cấu hình địa chỉ lắng nghe phù hợp với hạ tầng.

Ví dụ thay danh sách origin cho phép:

```bash
ALLOWED_ORIGINS='https://ptquanh.github.io,http://localhost:8080' node server/node.mjs
```

Giá trị này **thay thế** danh sách mặc định. Mỗi mục là origin chính xác, không có đường dẫn, không dùng `*`. Mặc định cho phép `https://ptquanh.github.io` và localhost/127.0.0.1 ở cổng 8080, 4173. CORS là cơ chế cho trình duyệt đọc phản hồi; đây là một endpoint nguồn công khai, không phải cơ chế đăng nhập.

## Triển khai Railway cho demo

Repository có `Dockerfile` ở gốc để Railway tự nhận diện. Image chỉ chứa Node.js 24 và ba tệp runtime của API, không cài package npm và không chạy database. `HOST=0.0.0.0` và `ALLOWED_ORIGINS=https://ptquanh.github.io` đã có trong image; ứng dụng đọc `PORT` do Railway cấp.

1. Trên Railway, tạo project/service từ GitHub và chọn repository `ptquanh/Visulize-Knowledge-Graph-Vietnamese-Legal`, nhánh `main`.
2. Giữ **Root Directory là gốc repo (`/`)**, không đổi thành `/server`: API còn cần `dist/vbpl.js` ở ngoài thư mục `server`. Railway tự dùng `Dockerfile`; không cần Build Command hoặc Start Command riêng.
3. Trong phần Deploy của service, đặt **Healthcheck Path = `/healthz`**. Endpoint này trả `{"status":"ok","service":"legal-kg-source-api"}` khi tiến trình sẵn sàng, không tải VBPL và không xác nhận VBPL đang truy cập được.
4. Deploy và dùng **Generate Domain** trong Public Networking để lấy domain HTTPS `*.up.railway.app` do Railway cấp. Để Railway định tuyến tới cổng `PORT` của service.
5. Mở `/healthz` trên domain vừa tạo. Sau đó đặt URL `https://<domain-thật>/api/source` vào `apiUrl` trong `dist/source-config.js` và cập nhật Pages. Kiểm tra một URL VBPL thật trên giao diện để xác nhận cả CORS và kết nối từ Railway tới nguồn.

Nếu cần thay CORS trong tab Variables, đặt `ALLOWED_ORIGINS=https://ptquanh.github.io` (origin không có tên repo hoặc đường dẫn). Không thêm token Railway hay GitHub vào frontend. Backend chưa được triển khai chỉ vì Dockerfile đã có trong repo; cần tạo service và có domain thực ở bước trên.

### Dùng trong hạn mức miễn phí

Theo [gói Free](https://docs.railway.com/pricing/free-plan) và [bảng giá](https://railway.com/pricing) được kiểm tra ngày 27/11/2026: Free có $1 tài nguyên/tháng, không cần thẻ; Trial của tài khoản mới có $5 dùng trong 30 ngày. Khi hết credit Free, service dừng tới kỳ tiếp theo hoặc khi nâng cấp. Khi Trial kết thúc, chọn Free trong Plans và redeploy nếu Railway yêu cầu; Hobby là gói trả phí.

Cho demo này, chỉ triển khai một service API; dữ liệu graph vẫn do giao diện xử lý và xuất JSON. Giữ chế độ Serverless của Free, dùng domain Railway cấp và theo dõi Usage. Không cần cron hoặc ping định kỳ để giữ service thức. Với Trial, có thể bật Serverless nếu tài khoản cho phép; cần redeploy để thiết lập có hiệu lực. Khi service đang ngủ, yêu cầu đầu có thể chậm hoặc trả 502; mở lại `/healthz` một lần để kiểm tra service đã thức rồi thử phân tích lại. Xem [Serverless](https://docs.railway.com/deployments/serverless).

Nếu tài khoản bị xếp vào **Limited Trial**, Railway có thể hạn chế kết nối đi ra Internet. Đây là điểm cần kiểm tra vì API phải gọi `https://vbpl.vn`; deploy thành công và `/healthz` trả 200 chưa chứng minh được luồng đọc văn bản. Xem [Full và Limited Trial](https://docs.railway.com/pricing/free-trial). API vẫn dừng khi nguồn từ chối truy cập.

Thiết lập dùng Dockerfile và dashboard. Không thêm `railway.json`/`railway.toml` mới vì [cấu hình cũ này đã bị deprecate](https://docs.railway.com/config-as-code/reference). Hướng dẫn chính thức: [Dockerfiles](https://docs.railway.com/builds/dockerfiles), [Healthchecks](https://docs.railway.com/deployments/healthchecks).

## Triển khai Cloudflare Worker

`worker.mjs` là module Worker dùng chung handler. `wrangler.jsonc` khai báo entrypoint và origin của Pages. Với tài khoản Cloudflare và Wrangler đã được thiết lập, chạy từ gốc repository:

```bash
npx wrangler dev --config server/wrangler.jsonc
npx wrangler deploy --config server/wrangler.jsonc
```

Trước khi deploy, chọn tên Worker và danh sách origin thích hợp. Cấu hình không chứa tài khoản, token hoặc bí mật. Quy trình deploy yêu cầu quyền trên tài khoản Cloudflare và có thể yêu cầu đăng nhập trong môi trường của người quản trị; không đặt token triển khai trong `dist/` hoặc trong JavaScript của trình duyệt.

Sau khi có URL HTTPS của API, cấu hình giao diện để gọi endpoint `/api/source` tại host đó. URL HTTPS là cần thiết cho bản Pages công khai; HTTP loopback chỉ dành cho phát triển tại máy. Việc chuẩn bị mã hoặc có Worker config chưa chứng minh host đã hoạt động: phải kiểm tra một lần đọc nguồn thật từ origin của Pages sau khi triển khai.

Tài liệu Cloudflare: [cấu hình Wrangler](https://developers.cloudflare.com/workers/wrangler/configuration/), [fetch handler](https://developers.cloudflare.com/workers/runtime-apis/handlers/fetch/).

## Ranh giới tải nguồn

- Chỉ nhận URL chi tiết hiện đại có UUID của `vbpl.vn` hoặc `www.vbpl.vn`, kể cả tiền tố ngôn ngữ `/vi/` và `/en/`. Không chuyển tiếp một URL tùy ý.
- Dùng GET thông thường, `User-Agent: LegalKGLab/1.0`, không cookie hoặc thông tin xác thực của người dùng.
- Kiểm tra từng chuyển hướng trước khi tải tiếp; tối đa 3 chuyển hướng, cùng miền nguồn cho phép và cùng UUID văn bản.
- Tối đa 4 MiB HTML và 25 giây cho toàn bộ thao tác; tải theo stream để dừng khi quá giới hạn.
- Trang có script `_fec_sbu` **và toàn văn hợp lệ** vẫn có thể đọc. Trang chỉ có challenge, lỗi 403, rỗng hoặc không có đúng nội dung văn bản bị từ chối; API không giải challenge hay thử kỹ thuật né chặn.
- HTML nguồn được trả dưới dạng chuỗi JSON. Script của nguồn không được thực thi. Giao diện phải dùng decoder và xử lý văn bản an toàn, không chèn HTML nguồn vào DOM sống.
- Phản hồi không được cache mặc định; upstream có thể thay đổi hoặc từ chối truy cập. API xử lý CORS cho giao diện nhưng không bảo đảm nguồn từ xa luôn đọc được.

## Kiểm tra

```bash
node tests/validate-source-api.mjs
```

Suite dùng handler thật, decoder thật và transport fixture để kiểm tra hợp đồng, CORS, UUID, nội dung, checksum, chuyển hướng, kích thước và timeout. Fixture là văn bản giả định trong mã kiểm thử, không được đưa vào bộ dữ liệu công khai.
