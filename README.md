# Sitemap Mindmap Analyzer

Nhập domain hoặc sitemap URL → AI (Gemini) phân cụm URL thành topic clusters → xem dạng mindmap, bảng, 2D/3D tree, xuất HTML/XMind.

Live: https://sitemap-analyzer.seo.workers.dev

## Kiến trúc

| Phần | Ở đâu | Ghi chú |
|---|---|---|
| Frontend React + Vite | `src/`, `index.html` → build ra `dist/` | Cloudflare **Workers Static Assets** phục vụ |
| API Express (`/api/*`) | `server/app.ts` | Chạy trong Cloudflare Worker qua `httpServerHandler` (`worker.ts`). Gọi Gemini, tải và parse sitemap |
| Back Log (lưu phân tích) | Supabase project `sitemap-analyzer` (ap-southeast-1), bảng `public.analyses` | Chỉ admin đọc/ghi được (RLS + bảng `public.app_admins`) |
| Đăng nhập | Supabase Auth, email + password | Chỉ cần khi lưu/mở Back Log. Phân tích thì ai cũng dùng được |

```
GitHub (main) ──push──▶ Cloudflare Workers Builds ──▶ npm run build ──▶ npx wrangler deploy
                                                           │
                                     Worker "sitemap-analyzer": dist/ (static) + /api/* (Express)
                                                           │
                                     Gemini API (secret GEMINI_API_KEY)     Supabase (Back Log)
```

## Deploy (Cloudflare Workers Builds)

Repo đã nối với Worker `sitemap-analyzer`. Mỗi lần push lên `main`, Cloudflare tự build và deploy.

Cloudflare dashboard → Workers & Pages → `sitemap-analyzer` → **Settings**:
- **Build → Build command:** `npm run build`
- **Build → Deploy command:** `npx wrangler deploy`
- **Variables and Secrets:** thêm **Secret** `GEMINI_API_KEY` (lấy ở https://aistudio.google.com/apikey)

Cấu hình Worker nằm trong `wrangler.jsonc` (tên Worker phải trùng `sitemap-analyzer`).

## Supabase

- Project: `sitemap-analyzer` (ref `sbsdxppfsqtixkvznarm`). URL và publishable key nằm trong `src/auth.ts`. Key này được thiết kế để dùng ở trình duyệt, quyền truy cập do Row Level Security quyết định.
- `public.analyses`: mỗi dòng là 1 phân tích đã lưu (meta + `payload` jsonb chứa tree và URL meta).
- `public.app_admins`: danh sách `user_id` được dùng Back Log. Không có policy nên không ai sửa được qua API, chỉ sửa trong dashboard/SQL.

Thêm admin:
1. Supabase dashboard → **Authentication → Users → Add user → Create new user**, nhập email + mật khẩu, tick **Auto Confirm User**.
2. **SQL Editor**, chạy:
   ```sql
   insert into public.app_admins (user_id)
   select id from auth.users where email = 'email-cua-ban@example.com';
   ```
3. Nên tắt đăng ký công khai: **Authentication → Sign In / Providers → Allow new users to sign up** = off.

## Chạy local

```bash
npm install
echo 'GEMINI_API_KEY="..."' > .env       # cho npm run dev (Node + Vite)
npm run dev                              # http://localhost:3000

echo 'GEMINI_API_KEY="..."' > .dev.vars  # cho Worker local
npm run preview:worker                   # build + wrangler dev, giống production
```

## Lưu ý

- Gói Workers Free giới hạn CPU khoảng 10ms mỗi request. Thời gian chờ Gemini hay chờ tải sitemap không tính, nhưng parse sitemap rất lớn có thể vượt. Nếu log báo `Exceeded CPU Time Limits`, cần nâng lên Workers Paid.
- Repo này được tạo từ Google AI Studio. Code đã chuyển từ Firebase (Google sign-in + Firestore) sang Supabase, và từ Cloud Run sang Cloudflare Workers. Đừng push lại từ AI Studio, vì nó sẽ ghi đè các thay đổi này.
