# Chạy bản đầy đủ trên PC cá nhân

Hướng dẫn này triển khai giao diện và API đọc nguồn trong Docker trên PC, sau đó dùng Cloudflare Tunnel để truy cập qua domain riêng. **GitHub Pages tiếp tục là bản xem nhanh độc lập**, phục vụ bộ dữ liệu đã công bố ngay cả khi PC tắt.

## Hai bản dùng chung mô hình dữ liệu

| Thành phần | GitHub Pages | Docker trên PC |
| --- | --- | --- |
| Graph, cây, metadata node và mô hình KG | Có | Có, dùng cùng mã giao diện |
| Bộ nguồn minh họa đã công bố | Có | Có |
| Đọc URL VBPL mới qua API của lab | Mặc định không cấu hình API | API cùng website tại `/api/source` |
| Dán văn bản, tải TXT/HTML/Markdown, nhập/xuất JSON | Xử lý tại trình duyệt | Xử lý tại trình duyệt |
| Dữ liệu người dùng nhập | `localStorage` của trình duyệt | `localStorage` của trình duyệt |
| PC tắt hoặc mất mạng | Pages vẫn dùng được nếu người xem có Internet | Domain bản đầy đủ tạm thời không truy cập được |

“Bản đầy đủ” hiện có nghĩa là **giao diện cùng API đọc nguồn được đóng gói và chạy cùng nhau**. Chưa có database dùng chung, tài khoản thành viên, hàng đợi thu thập hoặc tự đồng bộ dữ liệu giữa các trình duyệt.

```mermaid
flowchart TD
    P["GitHub Pages: xem nhanh"] --> S["Dataset và nguồn đã công bố"]
    P -->|"Mở bản đầy đủ"| T["Domain HTTPS qua Cloudflare Tunnel"]
    T --> D["Docker trên PC: giao diện và API"]
    D -->|"Lấy nguồn mới"| V["VBPL"]
    D -.->|"Xuất và công bố sau kiểm tra"| S
```

Mũi tên công bố trong sơ đồ là quy trình quản trị: xuất JSON, đối chiếu, rồi cập nhật bộ dữ liệu trên repository. API không tự push dữ liệu vào GitHub.

## 1. Chuẩn bị PC

- Cài Git và Docker có **Compose v2** (`docker compose`). Trên Windows, dùng [Docker Desktop với Linux containers](https://docs.docker.com/desktop/setup/install/windows-install/); WSL 2 là một lựa chọn backend được Docker hỗ trợ.
- Mở Docker Desktop và chờ engine sẵn sàng. Kiểm tra bằng `docker version` và `docker compose version`.
- Cần Internet khi build lần đầu và khi lấy nguồn VBPL. Domain công khai cần thêm tài khoản Cloudflare và domain đã được cấu hình trên Cloudflare.

Thực hiện các lệnh sau từ thư mục gốc repository. Tên miền `kg.example.org` trong tài liệu chỉ là ví dụ; thay bằng tên miền thực của bạn.

## 2. Chạy tại localhost trước

Nếu chưa có mã nguồn:

```bash
git clone https://github.com/ptquanh/Visualize-Knowledge-Graph-Vietnamese-Legal.git
cd Visualize-Knowledge-Graph-Vietnamese-Legal
```

Nếu đã có checkout, vào đúng thư mục rồi chạy `git pull --ff-only` sau khi lưu các thay đổi riêng.

Tạo cấu hình một lần. Với PowerShell:

```powershell
Copy-Item .env.example .env
```

Với Linux/macOS:

```bash
cp .env.example .env
```

Giữ cấu hình local ban đầu:

```dotenv
APP_PORT=8080
PUBLIC_ORIGIN=
```

Sau đó khởi động:

```bash
docker compose up -d --build
docker compose ps
```

Mở [http://localhost:8080/](http://localhost:8080/) và [http://localhost:8080/healthz](http://localhost:8080/healthz). Healthcheck trả về:

```json
{"status":"ok","service":"legal-kg-source-api"}
```

`compose.yaml` chỉ công bố cổng trên loopback `127.0.0.1`, phù hợp để chạy trên PC. Ứng dụng bên trong container lắng nghe ở cổng `8787`. Khi cần đổi cổng local, chỉnh `APP_PORT` theo hướng dẫn trong `.env.example` rồi chạy lại `docker compose up -d`.

`/healthz` chỉ xác nhận ứng dụng đang chạy. Để kiểm tra luồng đọc nguồn, mở **Phân tích nguồn**, nhập URL VBPL thật, phân tích và kiểm tra cách tải/thời điểm thu thập trong kết quả. Kết quả từ snapshot được ghi rõ là bản đã lưu; nó không chứng minh lần lấy trực tiếp qua API đã thành công.

## 3. Gắn domain riêng bằng Cloudflare Tunnel

Tunnel tạo kết nối đi ra từ PC tới Cloudflare. Có thể đưa ứng dụng ra Internet mà không cần IP public hoặc mở cổng vào modem. Máy vẫn phải bật, có mạng và chạy Docker. Xem [tổng quan Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/) và [hướng dẫn thiết lập chính thức](https://developers.cloudflare.com/tunnel/get-started/).

### Tạo tunnel và lưu token tại PC

1. Đưa domain vào Cloudflare và hoàn tất cấu hình DNS theo hướng dẫn của Cloudflare. Domain có thể vẫn được đăng ký tại nhà cung cấp hiện tại.
2. Trong Cloudflare dashboard, vào **Networking → Tunnels → Create Tunnel** và đặt tên, ví dụ `legal-kg-pc`.
3. Lấy **token của tunnel** từ phần thiết lập connector. Chỉ lấy giá trị token, không chép cả lệnh cài đặt.
4. Tạo thư mục và mở tệp token bằng PowerShell:

```powershell
New-Item -ItemType Directory -Force secrets | Out-Null
notepad .\secrets\cloudflared-token.txt
```

Dán token vào tệp, lưu bằng UTF-8 không BOM, chỉ giữ một dòng token. Không chọn UTF-16. Trên Linux/macOS, chuẩn bị tệp và quyền truy cập:

```bash
mkdir -p secrets
chmod 700 secrets
touch secrets/cloudflared-token.txt
chmod 644 secrets/cloudflared-token.txt
```

Sau đó dùng trình soạn thảo để nhập token vào tệp. Connector chạy bằng user riêng trong container và cần đọc được tệp được mount, nên `chmod 600` với tệp thuộc user PC có thể gây lỗi quyền. Thư mục `secrets/` có quyền `700` hạn chế người dùng khác trên host truy cập tệp; Compose chỉ mount riêng tệp vào connector.

Token chỉ nằm trên PC; không đặt trong `.env`, `dist/`, GitHub, ảnh chụp màn hình hoặc nội dung trò chuyện.

`compose.tunnel.yaml` cấp tệp này cho connector qua Docker secret tại `/run/secrets/cloudflared_token` và dùng tùy chọn `--token-file`. Thư mục `secrets/` được loại khỏi Git và Docker build context. Xem [Docker Compose secrets](https://docs.docker.com/compose/how-tos/use-secrets/) và [tham số token-file](https://developers.cloudflare.com/tunnel/reference/run-parameters/#token-file).

### Đặt domain của ứng dụng

Trong `.env`, đặt origin chính xác, có HTTPS và không có đường dẫn hoặc dấu `/` cuối:

```dotenv
APP_PORT=8080
PUBLIC_ORIGIN=https://kg.example.org
```

Trong cấu hình tunnel, thêm **Published application route**:

| Trường | Giá trị ví dụ |
| --- | --- |
| Hostname | `kg.example.org` |
| Service type | `HTTP` |
| Service URL | `http://app:8787` |

`app` là tên service trên mạng Docker chung. Connector phải truy cập `app:8787`; `localhost` bên trong container connector chỉ trỏ về chính connector.

Khởi động ứng dụng cùng tunnel:

```bash
docker compose -f compose.yaml -f compose.tunnel.yaml up -d --build
docker compose -f compose.yaml -f compose.tunnel.yaml ps
```

Chờ tunnel có trạng thái kết nối, rồi mở domain HTTPS thực và đường dẫn `/healthz`. Thử đọc một URL VBPL từ giao diện trên domain để kiểm tra cả origin và kết nối tới nguồn.

Frontend của bản Docker tự gọi `/api/source` trên cùng domain nhờ cấu hình runtime do Node phục vụ. **Không sửa `dist/source-config.js` thành domain PC chỉ để triển khai bản Docker.** Tệp tĩnh đó thuộc bản Pages; `apiUrl: ''` giúp Pages giữ vai trò độc lập.

Sau khi có domain chạy thật, có thể đặt `fullAppUrl` trong cấu hình Pages thành domain đó để hiện liên kết mở bản đầy đủ, rồi push và để workflow Pages triển khai. Đây là liên kết điều hướng, không làm Pages phụ thuộc API trên PC.

### Phạm vi truy cập

Route công khai cho phép người có URL truy cập ứng dụng. CORS chỉ kiểm soát origin trình duyệt được phép đọc API, không phải đăng nhập. Ứng dụng hiện chưa cung cấp tài khoản người dùng riêng. Nếu cần giới hạn cho thành viên lab, phải bổ sung và kiểm tra luồng xác thực: client nguồn hiện gửi `credentials: 'omit'`, nên không thể coi việc bật Cloudflare Access cho API là đã tương thích với MVP.

## 4. Vận hành hằng ngày

Chọn cùng bộ Compose đã dùng khi khởi động. Với bản có domain/tunnel:

| Việc cần làm | Lệnh |
| --- | --- |
| Bật hoặc áp dụng lại cấu hình | `docker compose -f compose.yaml -f compose.tunnel.yaml up -d` |
| Xem trạng thái | `docker compose -f compose.yaml -f compose.tunnel.yaml ps` |
| Xem log gần đây | `docker compose -f compose.yaml -f compose.tunnel.yaml logs --tail=100 app tunnel` |
| Dừng khi không dùng | `docker compose -f compose.yaml -f compose.tunnel.yaml stop` |
| Gỡ các container của lần chạy | `docker compose -f compose.yaml -f compose.tunnel.yaml down` |

Nếu chỉ chạy local, dùng `docker compose` không kèm hai tham số `-f`.

Trước buổi demo, bật PC, mở Docker Desktop, chạy `up -d`, kiểm tra `/healthz` và thử một văn bản mới. Để máy có mạng và không vào Sleep trong thời gian trình diễn. Có thể bật tùy chọn khởi động Docker Desktop khi đăng nhập nếu phù hợp với cách dùng PC.

Compose có `restart: unless-stopped`: container có thể khởi động lại khi Docker hoạt động trở lại, trừ khi bạn đã chủ động dừng nó. Sau lệnh `stop` hoặc `down`, dùng `up -d` để mở lại. Docker không bật được PC đang tắt hoặc đánh thức máy đang Sleep. Xem [chính sách restart của Docker](https://docs.docker.com/engine/containers/start-containers-automatically/).

Khi PC tắt, domain bản đầy đủ không thể tự phục vụ trang chuyển hướng. Chia sẻ sẵn [đường dẫn Pages](https://ptquanh.github.io/Visualize-Knowledge-Graph-Vietnamese-Legal/) làm nơi xem nhanh. Pages vẫn cần Internet; ứng dụng hiện chưa có service worker bảo đảm tải lại toàn bộ giao diện khi người xem mất mạng.

## 5. Dữ liệu, sao lưu và chuyển giữa hai bản

**Dữ liệu graph đang nằm trong trình duyệt**, gồm dữ liệu nhập và chỉnh sửa metadata. Docker hiện không ghi chúng vào volume hoặc database trên PC. Xóa container không xóa `localStorage` trong trình duyệt, nhưng xóa dữ liệu website, dùng trình duyệt khác hoặc đổi origin có thể khiến bộ dữ liệu cũ không xuất hiện.

`http://localhost:8080`, `https://kg.example.org` và GitHub Pages là ba origin khác nhau. Trước khi đổi địa chỉ, bấm **Xuất JSON** ở địa chỉ cũ, lưu tệp, rồi **Nhập JSON** tại địa chỉ mới. Chia sẻ tệp JSON cũng là cách trao đổi bộ dữ liệu giữa các thành viên trong MVP.

Một lần đọc URL thành công không tự tạo bản HTML cache bền vững hoặc cập nhật bộ nguồn công bố. Dataset được lưu có nguồn trích xuất và bằng chứng, còn kho snapshot thô trong repository hiện chỉ có một hồ sơ VBPL đã thu thập. Khi API lỗi, bản nguồn dự phòng chỉ dùng được nếu có snapshot khớp URL.

Để công bố dữ liệu mới cho Pages, người quản trị thực hiện một lần phát hành có kiểm tra: chọn bộ JSON, đối chiếu nội dung và phạm vi, cập nhật dữ liệu đi kèm qua repository, rồi xem kết quả workflow Pages. Giữ mã phiên bản, thời điểm thu thập và trạng thái kiểm duyệt. Thời điểm thu thập/ghi nhận không tự trở thành ngày hiệu lực pháp lý; xem [schema temporal KG](schema.md).

Kho dữ liệu dùng chung, tự lưu HTML nguồn, hàng đợi URL và đồng bộ giữa các bản là những bước phát triển tiếp theo. Hiện chưa có tác vụ chạy ngầm hoặc tiếp nhận URL khi PC tắt.

## 6. Cập nhật mã và kiểm tra lại

Xuất JSON đang làm việc và giữ cấu hình `.env`/token trên PC. Sau đó, từ thư mục repository:

```bash
git pull --ff-only
docker compose -f compose.yaml -f compose.tunnel.yaml pull tunnel
docker compose -f compose.yaml -f compose.tunnel.yaml up -d --build
```

Image connector được cố định theo phiên bản và digest trong `compose.tunnel.yaml`; `pull tunnel` lấy đúng image đó, không tự nâng lên một phiên bản mới. Khi chủ động đổi phiên bản connector, kiểm tra release và chạy lại lệnh pull/recreate. Build lại ứng dụng không đổi dữ liệu trình duyệt hoặc tự phát hành dataset lên Pages.

Sau cập nhật, mở trang, kiểm tra graph/cây, `/healthz` và một URL VBPL thật. Healthcheck thành công không bảo đảm VBPL cho phép lượt truy cập đó. API luôn giữ ranh giới tải nguồn trong [server/README.md](../server/README.md#ranh-giới-tải-nguồn).

## 7. Xử lý lỗi thường gặp

| Hiện tượng | Kiểm tra |
| --- | --- |
| Docker báo không kết nối được engine | Mở Docker Desktop, chờ engine sẵn sàng, xác nhận đang dùng Linux containers. |
| `localhost:8080` không mở | Xem `docker compose ps` và log `app`; kiểm tra cổng có bị ứng dụng khác dùng không. |
| Tunnel báo thiếu token hoặc token không hợp lệ | Kiểm tra đúng tệp `secrets/cloudflared-token.txt`, chỉ có token một dòng; lưu UTF-8 không BOM. Không in token ra log. |
| Local chạy nhưng domain báo lỗi gateway | Kiểm tra PC/mạng, trạng thái connector và route `http://app:8787`. |
| API báo origin chưa được phép | Kiểm tra `PUBLIC_ORIGIN` đúng HTTPS origin thực, không có đường dẫn hoặc dấu `/` cuối; chạy lại `up -d`. |
| Domain đổi nhưng graph nhập trước đó biến mất | Dữ liệu thuộc origin cũ; mở lại origin đó, xuất JSON và nhập ở domain mới. |
| `/healthz` tốt nhưng đọc VBPL lỗi | Đọc thông báo nguồn; có thể VBPL từ chối, timeout hoặc URL chưa được hỗ trợ. Thử nguồn thật và đối chiếu transport trước khi kết luận. |
| Phân tích được nhưng ghi là bản nguồn đã lưu | Ứng dụng đã dùng snapshot dự phòng; chưa xác nhận API lấy được bản mới. |
| PC tắt, Pages vẫn hiện dữ liệu cũ | Đúng theo thiết kế: Pages phục vụ dataset đã công bố, không đồng bộ theo trạng thái PC. |

Các tệp cấu hình chuẩn bị sẵn không tự tạo tunnel, đăng ký domain hoặc triển khai lên PC. Những bước cần tài khoản Cloudflare và chạy Docker được người quản trị thực hiện trên máy của mình, sau đó kiểm tra luồng thật.
