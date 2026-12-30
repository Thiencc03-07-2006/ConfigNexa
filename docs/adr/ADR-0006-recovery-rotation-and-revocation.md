# ADR-0006 — Phục hồi, xoay khóa và thu hồi quyền (OD-5)

- **Trạng thái** — ACCEPTED
- **Ngày phê duyệt** — 2026-12-30
- **Phạm vi** — Quyết định kiến trúc và bất biến bảo mật cho F01–F04, F06–F08, F11–F14 và F22. Chưa triển khai.

## Bối cảnh

Mỗi Environment có [khóa nội dung độc lập](ADR-0002-key-custody-and-distribution.md). Một người có thể được cấp quyền từ nhiều vai trò, từng nhận khóa hoặc giữ bản sao ngoài hệ thống. Thu hồi quyền trên Backend không xóa từ xa plaintext, ciphertext hay khóa đã lấy.

## Quyết định và bất biến bảo mật

### Thu hồi và bảo vệ dữ liệu tương lai

Backend thu hồi ngay authorization và ngừng cấp dữ liệu khóa trong phạm vi bị gỡ. Xét quyền hiệu lực còn lại sau thay đổi membership hoặc role. Mất quyền ghi nhưng vẫn có quyền đọc hợp lệ không tự động buộc xoay khóa.

Khi một chủ thể đã được cấp khả năng giải mã nay mất quyền giải mã hiệu lực, **bắt buộc bảo vệ dữ liệu tương lai của Environment khỏi chủ thể đó ngay từ MVP**. Nếu chưa đáp ứng policy, Environment chuyển sang `ROTATION_REQUIRED`. Backend phải kiểm tra quyền và trạng thái bảo vệ tại thời điểm quyết định ghi thành công. Chặn hoàn tất ghi secret, import, push và rollback chịu ảnh hưởng nếu quyền hoặc trạng thái bảo vệ đã lỗi thời. Environment không bị ảnh hưởng tiếp tục hoạt động.

Lỗi một phần, retry, mất phản hồi, thao tác đồng thời hoặc client mất kết nối không được khôi phục quyền đã thu hồi, làm mất chuyển đổi đang chờ, cho phép ghi lỗi thời hoặc tạo hiệu ứng nghiệp vụ trùng. Remove & Rotate và gỡ nhiều thành viên cùng lúc là mục tiêu UX. Có thể phải gián đoạn ghi. Xoay khóa mã hóa không thay đổi credential của bên thứ ba đã bị sao chép. Phải đánh giá và thay credential thực bị lộ tại nguồn.

### Lịch sử và dữ liệu hiện hành

Quyền đọc lịch sử được cấp riêng theo Environment và Backend kiểm tra tại thời điểm truy cập. Thành viên mới không mặc nhiên đọc mọi revision cũ. Người được đọc dữ liệu hiện hành phải đọc được toàn bộ trạng thái hiện hành hợp lệ dù các giá trị thuộc nhiều phiên bản khóa. MVP không cam kết cách ly mật mã tuyệt đối giữa mọi giai đoạn lịch sử.

Giữ lịch sử bất biến và khả năng phục hồi phần lịch sử cần giữ. [Rollback trên client](ADR-0005-ciphertext-and-metadata-contract.md) phải có quyền lịch sử, quyền ghi hiện tại và Vault đã mở. Áp dụng chính sách bảo vệ tại lúc ghi thành công, kể cả khi phiên bản nguồn cách khóa hiện tại nhiều thế hệ.

### Recovery Authority và Recovery Kit

Trong MVP, chỉ định rõ **một Owner có thẩm quyền cho từng Environment** làm Recovery Authority. Một Owner có thể phụ trách nhiều Environment. Vai trò Owner không tự cấp quyền phục hồi toàn Project.

- Cùng Owner được phân công cho nhiều Environment **trong cùng một Project** có thể dùng chung một bộ dữ liệu phục hồi offline (Recovery Kit) cho tập Environment được giao. Khi Recovery Authority khác nhau hoặc Owner yêu cầu cách ly phục hồi, bắt buộc dùng bộ riêng.
- Bộ dùng chung có khả năng phục hồi toàn bộ phạm vi mật mã thực tế của nó. Tài liệu sản phẩm và giao diện phải công bố đúng phạm vi này. Việc dùng chung không thay thế các Environment Key độc lập. Khi mất hoặc nghi lộ bộ dùng chung, đánh giá mọi Environment mà bộ đó thực sự phục hồi được.
- Owner được giao giữ dữ liệu phục hồi bí mật ở chế độ offline. Backend có thể giữ khóa công khai đã duyệt và dữ liệu phục hồi cần thiết đã mã hóa, không được tự giải mã. Phạm vi phải bao phủ cả lịch sử liên quan cần giữ. Có thể không khôi phục được dữ liệu nếu mất hết dữ liệu phục hồi khả dụng.
- Đánh giá lại phạm vi phục hồi và bảo vệ dữ liệu tương lai khi tạo Environment, chuyển ownership, đổi Recovery Authority, mất hoặc nghi lộ dữ liệu phục hồi và restore backup. Gỡ Owner không hủy dữ liệu khóa mà người đó từng nhận.

### Thu hồi khẩn cấp và Owner cuối cùng

Chia sẻ đặc quyền trong MVP thuộc Owner có thẩm quyền. Một chủ thể được cấp quyền riêng, phạm vi hẹp, có thể khởi động thu hồi khẩn cấp ngay cả khi không có tab Owner hoạt động. Quyền này không tự cấp khả năng giải mã, chia sẻ đặc quyền, phục hồi, ownership hay quyền quản trị bổ sung.

F03 cấm xóa membership hoặc hạ vai trò Owner cuối cùng theo luồng thông thường. Có thể vô hiệu hóa credential của Owner cuối cùng bị xâm nhập theo [ADR-0004](ADR-0004-web-session-and-cli-pat.md). Không tự chuyển ownership hoặc nâng quyền người khác. Thao tác đặc quyền có thể tạm dừng cho tới khi hoàn tất phục hồi hợp lệ. Phục hồi tài khoản không thay thế phục hồi khóa.

### Khôi phục từ backup

Sau restore database hoặc backup liên quan, phải đối soát authorization, tình trạng credential, tính hiện hành của danh tính mật mã và vòng đời bảo vệ trước khi tiếp tục thao tác nhạy cảm chưa xác định được hiệu lực. Ciphertext xác thực được hoặc bản ghi phiên từng hợp lệ không chứng minh trạng thái còn mới.

## Phương án đã cân nhắc và hệ quả

Khóa ghi toàn Project làm gián đoạn cả Environment không liên quan. Chỉ cho Owner thu hồi khẩn cấp tạo phụ thuộc vào sự có mặt của Owner. Tách phạm vi thu hồi giúp duy trì hoạt động nhưng cần theo dõi chuyển đổi dở dang. Recovery Kit riêng từng Environment thu hẹp phạm vi rủi ro. Ngoại lệ dùng chung giúp giảm số bộ cần giữ và mở rộng phạm vi ảnh hưởng khi mất bộ.

## MVP, phần còn mở và kiểm chứng

MVP phải đáp ứng thu hồi, bảo vệ dữ liệu mới và phục hồi nêu trên. Tự động hóa nâng cao thuộc F22/P1. Chưa chọn giao thức recovery, cách wrap hay cơ chế điều phối đồng thời. Kiểm chứng xung đột với push, import, rollback, mất kết nối và retry. **Trước beta**, kiểm chứng recovery và restore gồm lịch sử, thay Owner, phạm vi bộ dùng chung, mất dữ liệu phục hồi và ngăn phục hồi lại quyền đã bị thu hồi.
