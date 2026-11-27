# Máy chủ ứng dụng và Source API cho VBPL

Node có thể phục vụ **giao diện và API cùng website** cho bản Docker đầy đủ, hoặc chạy riêng API đọc nguồn. API đọc **trang chi tiết VBPL công khai**, xác nhận toàn văn thuộc đúng UUID rồi trả HTML và checksum cho giao diện KG; bộ giải mã `dist/vbpl.js` dùng chung giữa các bản.

**Cách triển khai chính hiện tại: PC cá nhân + Docker + Cloudflare Tunnel.** Xem [hướng dẫn đầy đủ](../docs/self-hosting.md). GitHub Pages tiếp tục phục vụ `dist/` như bản xem nhanh độc lập. Các tệp cấu hình không tự tạo domain hoặc tunnel; cần khởi động và kiểm tra trên PC của người quản trị.

## Bản đầy đủ bằng Docker

Từ thư mục gốc, tạo `.env` từ `.env.example`, sau đó:

```bash
docker compose up -d --build
```

Mở `http://localhost:8080/`. Dockerfile mặc định build bản `full`, đặt `SERVE_UI=1`, lắng nghe `0.0.0.0` trong container và đọc `PORT`. Compose công bố cổng trên loopback của PC, dùng healthcheck `/healthz` và chính sách `unless-stopped`.

| Đường dẫn trong bản đầy đủ | Vai trò |
| --- | --- |
| `/` | Giao diện graph/cây và lab |
| `/source-config.js` | Cấu hình runtime công khai: API `/api/source` cùng origin, đường dẫn nguồn đã lưu và liên kết Pages |
| `/api/source?url=…` | Lấy một nguồn VBPL được hỗ trợ |
| `/healthz` | Kiểm tra tiến trình sẵn sàng, không tải VBPL |
| Các tệp công khai trong `dist/` | JavaScript, CSS, dữ liệu và các nguồn đã công bố |

Node chỉ phục vụ các tệp giao diện trong `dist/`; `.env` không thuộc thư mục công khai và cấu hình runtime không chứa token. Giao diện và API cùng website hoạt động ở localhost hoặc domain riêng mà không cần khai báo domain trong biến môi trường. Ứng dụng gọi API tương đối cùng website; không cần sửa `dist/source-config.js` của Pages.

`compose.tunnel.yaml` bổ sung connector Cloudflare, lấy `CF_TOKEN` từ `.env` và truyền riêng cho container `tunnel` dưới tên `TUNNEL_TOKEN`. Đây là token connector của Cloudflare Tunnel, không phải API token của tài khoản Cloudflare. Trong dashboard, route domain tới `http://app:8787`, là tên service và cổng trên mạng Compose. Quy trình tạo tunnel, cấu hình `.env` và các lệnh bật/tắt nằm trong [docs/self-hosting.md](../docs/self-hosting.md#3-gắn-domain-riêng-bằng-cloudflare-tunnel). Chỉ chạy `compose.yaml` tại localhost thì có thể để `CF_TOKEN` trống.

Ứng dụng hiện **chưa lưu graph vào volume/database**, chưa chia sẻ chỉnh sửa giữa các thành viên. `localStorage` và JSON import/export tiếp tục là cơ chế lưu/trao đổi dữ liệu. Chạy Docker không tự tạo bản sao lưu dữ liệu trình duyệt.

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

Yêu cầu Node.js 24. Mã production dùng API chuẩn và các module Node tích hợp, không có package runtime cần cài. Mặc định chạy **API-only**:

```bash
node server/node.mjs
```

Mặc định API lắng nghe ở `http://127.0.0.1:8787/api/source`. Để chạy cả giao diện và API cùng website trên cổng local, với shell POSIX:

```bash
SERVE_UI=1 PORT=8080 node server/node.mjs
```

Với PowerShell:

```powershell
$env:SERVE_UI='1'
$env:PORT='8080'
node server/node.mjs
```

Các biến cấu hình:

| Biến | Mục đích |
| --- | --- |
| `SERVE_UI` | `1` phục vụ giao diện + API; `0` hoặc không đặt chỉ phục vụ API |
| `HOST` | Địa chỉ lắng nghe; mặc định `127.0.0.1`, Docker dùng `0.0.0.0` |
| `PORT` | Cổng Node; mặc định `8787` |
| `ALLOWED_ORIGINS` | Tùy chọn cho frontend khác origin: danh sách origin được phép đọc API, phân cách bằng dấu phẩy; thay thế danh sách mặc định |

`APP_PORT` là cổng phía PC của Compose, không phải cổng nội bộ Node. `CF_TOKEN` chỉ dành cho connector trong `compose.tunnel.yaml`, không được truyền cho ứng dụng Node. Domain được map trong Cloudflare dashboard; cấu hình `.env` mẫu nằm ở [`.env.example`](../.env.example).

Nếu chủ động triển khai frontend và API ở hai origin khác nhau, ví dụ thay danh sách origin cho phép:

```bash
ALLOWED_ORIGINS='https://ptquanh.github.io,http://localhost:8080' node server/node.mjs
```

`ALLOWED_ORIGINS` **thay thế** danh sách mặc định cho yêu cầu khác origin. Mỗi mục là origin chính xác, không có đường dẫn, không dùng `*`. Handler mặc định cho phép `https://ptquanh.github.io` và localhost/127.0.0.1 ở cổng 8080, 4173. Bản đầy đủ tự xử lý yêu cầu cùng origin nên không cần thêm domain của nó vào danh sách này. CORS là cơ chế cho trình duyệt đọc phản hồi; đây là một endpoint nguồn công khai, không phải cơ chế đăng nhập.

### Image chỉ chạy API

Dockerfile giữ target `api` để sử dụng API riêng:

```bash
docker build --target api -t legal-kg-api .
docker run --rm -p 127.0.0.1:8787:8787 legal-kg-api
```

Target mặc định `full` cũng có thể chạy API-only bằng biến runtime `SERVE_UI=0`. Các lựa chọn hosting API riêng bên dưới vẫn dùng hợp đồng HTTP trên; chúng không bắt buộc đối với cấu hình PC + Tunnel.

## Triển khai Railway cho demo

Đây là lựa chọn **API riêng**, giữ để dùng khi cần. Railway tự nhận `Dockerfile` ở gốc. Dockerfile mặc định hiện chứa cả giao diện; đặt `SERVE_UI=0` trong Variables nếu chỉ muốn chạy API. Ứng dụng đọc `PORT` do Railway cấp và dùng `HOST=0.0.0.0` trong image. Nếu tự build một image API để triển khai, dùng target `api` như ví dụ trên.

1. Trên Railway, tạo project/service từ GitHub và chọn repository `ptquanh/Visualize-Knowledge-Graph-Vietnamese-Legal`, nhánh `main`.
2. Giữ **Root Directory là gốc repo (`/`)**, không đổi thành `/server`: API còn cần `dist/vbpl.js` ở ngoài thư mục `server`. Railway tự dùng `Dockerfile`; không cần Build Command hoặc Start Command riêng.
3. Trong Variables, đặt `SERVE_UI=0` và `ALLOWED_ORIGINS` thành origin của frontend sẽ sử dụng API. Trong phần Deploy, đặt **Healthcheck Path = `/healthz`**. Endpoint này trả `{"status":"ok","service":"legal-kg-source-api"}` khi tiến trình sẵn sàng, không tải VBPL và không xác nhận VBPL đang truy cập được.
4. Deploy và dùng **Generate Domain** trong Public Networking để lấy domain HTTPS `*.up.railway.app` do Railway cấp. Để Railway định tuyến tới cổng `PORT` của service.
5. Mở `/healthz` trên domain vừa tạo. Với một frontend được chủ động cấu hình dùng API riêng, đặt URL `https://<domain-thật>/api/source` vào cấu hình nguồn của frontend đó. Giữ Pages độc lập thì tiếp tục để `apiUrl: ''`. Kiểm tra một URL VBPL thật để xác nhận cả CORS và kết nối từ Railway tới nguồn.

Nếu cần thay CORS trong tab Variables, đặt `ALLOWED_ORIGINS=https://ptquanh.github.io` (origin không có tên repo hoặc đường dẫn). Không thêm token Railway hay GitHub vào frontend. Backend chưa được triển khai chỉ vì Dockerfile đã có trong repo; cần tạo service và có domain thực ở bước trên.

### Dùng trong hạn mức miễn phí

Theo [gói Free](https://docs.railway.com/pricing/free-plan) và [bảng giá](https://railway.com/pricing) được kiểm tra ngày 27/11/2026: Free có $1 tài nguyên/tháng, không cần thẻ; Trial của tài khoản mới có $5 dùng trong 30 ngày. Khi hết credit Free, service dừng tới kỳ tiếp theo hoặc khi nâng cấp. Khi Trial kết thúc, chọn Free trong Plans và redeploy nếu Railway yêu cầu; Hobby là gói trả phí.

Cho demo này, chỉ triển khai một service API; dữ liệu graph vẫn do giao diện xử lý và xuất JSON. Giữ chế độ Serverless của Free, dùng domain Railway cấp và theo dõi Usage. Không cần cron hoặc ping định kỳ để giữ service thức. Với Trial, có thể bật Serverless nếu tài khoản cho phép; cần redeploy để thiết lập có hiệu lực. Khi service đang ngủ, yêu cầu đầu có thể chậm hoặc trả 502; mở lại `/healthz` một lần để kiểm tra service đã thức rồi thử phân tích lại. Xem [Serverless](https://docs.railway.com/deployments/serverless).

Nếu tài khoản bị xếp vào **Limited Trial**, Railway có thể hạn chế kết nối đi ra Internet. Đây là điểm cần kiểm tra vì API phải gọi `https://vbpl.vn`; deploy thành công và `/healthz` trả 200 chưa chứng minh được luồng đọc văn bản. Xem [Full và Limited Trial](https://docs.railway.com/pricing/free-trial). API vẫn dừng khi nguồn từ chối truy cập.

Thiết lập dùng Dockerfile và dashboard. Không thêm `railway.json`/`railway.toml` mới vì [cấu hình cũ này đã bị deprecate](https://docs.railway.com/config-as-code/reference). Hướng dẫn chính thức: [Dockerfiles](https://docs.railway.com/builds/dockerfiles), [Healthchecks](https://docs.railway.com/deployments/healthchecks).

## Triển khai Cloudflare Worker

Đây là lựa chọn API serverless riêng. **Cloudflare Worker và Cloudflare Tunnel là hai cách triển khai khác nhau:** Worker chạy mã API trên Cloudflare; Tunnel chuyển truy cập tới ứng dụng Docker trên PC. Cấu hình PC hiện tại dùng Tunnel và không cần deploy Worker.

`worker.mjs` là module Worker dùng chung handler. `wrangler.jsonc` khai báo entrypoint và origin cho phép. Với tài khoản Cloudflare và Wrangler đã được thiết lập, chạy từ gốc repository:

```bash
npx wrangler dev --config server/wrangler.jsonc
npx wrangler deploy --config server/wrangler.jsonc
```

Trước khi deploy, chọn tên Worker và danh sách origin thích hợp. Cấu hình không chứa tài khoản, token hoặc bí mật. Quy trình deploy yêu cầu quyền trên tài khoản Cloudflare và có thể yêu cầu đăng nhập trong môi trường của người quản trị; không đặt token triển khai trong `dist/` hoặc trong JavaScript của trình duyệt.

Sau khi có URL HTTPS của API, cấu hình frontend sử dụng API riêng để gọi endpoint `/api/source` tại host đó. Pages tiếp tục để trống `apiUrl` nếu giữ bản xem nhanh độc lập. HTTP loopback chỉ dành cho phát triển tại máy. Việc chuẩn bị mã hoặc có Worker config chưa chứng minh host đã hoạt động: phải kiểm tra một lần đọc nguồn thật từ origin của frontend sau khi triển khai.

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
node tests/validate-selfhost.mjs
```

Suite API dùng handler thật, decoder thật và transport fixture để kiểm tra hợp đồng, CORS, UUID, nội dung, checksum, chuyển hướng, kích thước và timeout. Suite self-host kiểm tra phục vụ giao diện, cấu hình runtime và ranh giới tệp công khai/API. Fixture là văn bản giả định trong mã kiểm thử, không được đưa vào bộ dữ liệu công khai. Kiểm tra này không thay thế việc build/chạy Docker trên PC, kết nối tunnel và đọc một nguồn thật qua domain.

CI kiểm tra cấu hình Compose với `CF_TOKEN` giả định; không dùng token thật và không chạy kết nối Cloudflare Tunnel.
