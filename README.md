# SavdoFlow — Offline-First Ombor, Kassa (POS), Ishchilar va Smena Tizimi

SavdoFlow — React, TypeScript, Dexie.js (IndexedDB) va PostgreSQL (Supabase) asosida ishlovchi oflayn-first chakana savdo, ombor, nasiya, vozvrat, ishchilar boshqaruvi va smena (Z-hisobot) PWA ilovasi.

## Xususiyatlar
- **3 ta til:** O'zbekcha (`UZ`), Русский (`RU`), English (`EN`)
- **Alohida panellar:** Admin panel (`OWNER`) va Xodim paneli (`Kassir`, `Omborchi`, `Yuk tushiruvchi`) ruxsatlar nazorati bilan
- **Ishchilar moduli:** Xodim qo'shish, lavozim va ruxsatlar belgilash, maosh/stavka, oxirgi kirish va harakatlar tarixi
- **Oflayn-first sinxronizatsiya:** Barcha yozuvlar avval lokal IndexedDB'ga saqlanadi va internet bo'lganda Supabase PostgreSQL bazasiga sinxronlanadi

## GitHub va Render'da ishga tushirish

### 1. Supabase (PostgreSQL) tayyorlash
1. Supabase'da yangi loyiha oching.
2. **SQL Editor** bo'limiga `supabase/schema.sql` fayli matnini joylab **Run** bosing.
3. **Project Settings -> API** dan `Project URL` va `anon public` kalitini oling.

### 2. GitHub'ga yuklash
```bash
git init
git add .
git commit -m "SavdoFlow initial production commit"
git branch -M main
git remote add origin https://github.com/<username>/<repo>.git
git push -u origin main
```

### 3. Render'da Static Site sifatida joylash
1. Render Dashboard -> **New + -> Static Site** ni tanlang (yoki `render.yaml` Blueprint ishlating).
2. **Build Command:** `npm install && npm run build`
3. **Publish Directory:** `dist`
4. **Environment Variables** bo'limiga qo'shing (ixtiyoriy — ilova ichidagi Sozlamalardan ham kiritish mumkin):
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
5. **Redirects / Rewrites:** `/*` -> `/index.html` (`Rewrite`, `public/_redirects` va `render.yaml` ichida tayyor).
