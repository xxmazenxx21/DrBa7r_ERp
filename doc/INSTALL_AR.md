# دليل تسطيب DrBa7r ERP على Windows

الدليل ده للي هيسطّب السيستم عند العميل (Week 6 Task 9، القرارين 19 و 20).
العميل بياخد **ملف zip واحد** + برنامج تسطيب PostgreSQL 17. على اللابتوب بتاعه بنشغّل أمر واحد
(`install.ps1`)، والسيستم بيشتغل **كخدمة Windows بتقوم لوحدها** أول ما الجهاز يفتح (حتى من غير ما حد يعمل login).
العميل **مش محتاج** يسطّب Node ولا Docker. (Docker بيفضل زي ما هو للتطوير ولأحمد بتاع الفرونت.)

> رسايل السكريبتات بالإنجليزي عن قصد: شاشة PowerShell ممكن متعرضش العربي صح.

> **انسخ الأوامر من الملف ده نفسه أو من المتصفح، مش من الواتساب: الواتساب بيشيل علامات `*` و `_`**
> (بيحوّلهم لتنسيق: `KEY_NAME` بتبقى `KEYNAME`، و `*.ps1` بتبوظ). أمر متغيّر = أمر غلط من غير ما حد ياخد باله.

---

## 1. المتطلبات

**جهاز العميل:**

- Windows 10 أو Windows 11، **64-bit (x64)**.
- 2 جيجا فاضيين على الأقل على `C:`.
- حساب Administrator على الجهاز (التسطيب بيتعمل بـ "Run as administrator").
- البورتات `3000` (الـ API) و `8080` (الفرونت) فاضيين (أو تختار غيرهم بـ `-Port` و `-WebPort`).
- البورت `5432` فاضي لو PostgreSQL مش متسطّب (يعني مفيش PostgreSQL تاني شغال).

**جهازك إنت (اللي بتعمل عليه الـ zip):** جهاز **Windows x64** عليه:

- Node.js 22 و npm، و git.
- الريبو بتاع الباك إند (ده) والريبو بتاع الفرونت (`dr-bahr-erp`).

> **الـ zip لازم يتعمل على Windows.** مكتبة `bcrypt` و محركات Prisma اللي جوه `node_modules` بتتبني حسب نظام التشغيل،
> فـ zip معمول على Linux أو Mac **مش هيشتغل** عند العميل.

---

## 2. اللي تجهّزه قبل ما تروح للعميل

### أ) PostgreSQL 17 لـ Windows

نزّل برنامج التسطيب الرسمي بتاع EDB من:
<https://www.enterprisedb.com/downloads/postgres-postgresql-downloads>

اختار **PostgreSQL 17.x** و **Windows x86-64**. هينزل ملف زي `postgresql-17.6-1-windows-x64.exe` (حوالي 350 ميجا).
الملف ده **مش جوه الـ zip** (حجمه كبير): بتديه لـ `install.ps1` بـ `-PostgresInstaller`.

> لازم **17** بالظبط (نفس نسخة `docker-compose.yml`): أدوات الباك أب `pg_dump` / `pg_restore` لازم تبقى نفس نسخة السيرفر.

### ب) بناء الفرونت (من غير ما نغيّر فيه حاجة)

الفرونت Vite + React (SPA). عنوان الـ API بيتحط **وقت البناء** من `VITE_API_URL`. في فولدر الفرونت:

```bash
npm ci
VITE_API_URL=http://localhost:3000 npm run build
```

على PowerShell نفس الأمر بيتكتب كده:

```powershell
npm ci
$env:VITE_API_URL = 'http://localhost:3000'; npm run build; Remove-Item Env:VITE_API_URL
```

الناتج في فولدر `dist\` جوه ريبو الفرونت (لازم يبقى فيه `index.html`).

> **أجهزة تانية على الشبكة؟** الفرونت المبني بـ `localhost:3000` بيكلّم الـ API **على نفس الجهاز اللي فاتح المتصفح**.
> عشان جهاز تاني في المكتب يشتغل، ابني الفرونت بـ IP اللابتوب اللي عليه السيستم (والأحسن يبقى IP ثابت من الراوتر):
> `VITE_API_URL=http://192.168.1.20:3000 npm run build`، وسطّب بـ `-AllowNetwork`.

### ج) بناء الـ zip (على Windows)

في فولدر الباك إند، على فرع `main` بعد ما الـ tests تعدّي:

```powershell
git checkout main; git pull origin main
npm test
npm run test:e2e
npm run release -- -FrontendDir C:\path\to\dr-bahr-erp\dist
```

`npm run release` = `powershell -ExecutionPolicy Bypass -File scripts/release.ps1`. بيعمل:

1. `npm ci` و `npm run build`.
2. فولدر `release\drba7r-<version>-win-x64\` فيه:
   - `app\` (dist, generated, prisma, prisma.config.ts, package.json, scripts, node_modules — من غير src ولا test)
   - `runtime\node\node.exe` (Node 22 win-x64 portable؛ بينزّله من nodejs.org ويتأكد من الـ SHA256، أو تديه ملف بـ `-NodeZip`)
   - `tools\DrBa7r.exe` (برنامج WinSW x64 اللي بيشغّل الخدمة؛ بينزّله من GitHub، أو تديه بـ `-WinSWExe`)
   - `installer\*.ps1` (install, backup-now, restore, uninstall, common)
   - `frontend\` (لو اديته `-FrontendDir`)
   - `VERSION`
3. `release\drba7r-<version>-win-x64.zip` وبيطبع الـ SHA256 بتاعه.

من غير `-FrontendDir` الـ zip بيبقى API بس (بيطبع تحذير).

---

## 3. التسطيب عند العميل

1. انسخ الـ zip وبرنامج PostgreSQL على اللابتوب، مثلًا في `C:\DrBa7r-setup\`.
2. فك الـ zip **برّه** `C:\DrBa7r` (مثلًا: كليك يمين > Extract All > `C:\DrBa7r-setup\`).
   خلّي المسار قصير (`C:\DrBa7r-setup`) عشان ملفات `node_modules` مسارها طويل.
3. افتح **PowerShell كـ Administrator** (Start > اكتب PowerShell > كليك يمين > Run as administrator).
4. شغّل الأمر ده بالظبط (غيّر الأسماء):

```powershell
cd C:\DrBa7r-setup\drba7r-1.0.0-win-x64
powershell -ExecutionPolicy Bypass -File .\installer\install.ps1 -PostgresInstaller C:\DrBa7r-setup\postgresql-17.6-1-windows-x64.exe -AdminUsername owner -BackupCopyDir "D:\DrBa7r-backups"
```

- هيسألك على **باسورد مدير النظام** (مخفي، مرتين). 8 حروف على الأقل، ومينفعش `admin123`.
- `-BackupCopyDir`: فولدر **برّه** اللابتوب للنسخة التانية (فولدر OneDrive / Google Drive، أو فلاشة). لو مكتبتهوش هيسألك (Enter فاضي = مفيش نسخة تانية، **مش مستحسن**).
- `-AllowNetwork`: زوّده لو فيه أجهزة تانية على نفس الشبكة (بيفتح البورتين في الـ Firewall للشبكات الـ Private بس، وبيطبع IP الجهاز).
- `-Port 3000` و `-WebPort 8080`: البورتات (الافتراضي).
- لو PostgreSQL 17 **متسطّب قبل كده** (خدمة `postgresql-x64-17` موجودة): متكتبش `-PostgresInstaller`، وهيسألك على باسورد اليوزر `postgres` بتاعه.

### السكريبت بيعمل إيه بالترتيب

1. يتأكد: Administrator، Windows 10/11 x64، 2 جيجا فاضيين، البورتات فاضية.
   لو `C:\DrBa7r\config\.env` موجود **بيقف**: `already installed: use update.ps1` (عمره ما يكتب فوق تسطيبة).
2. PostgreSQL 17: لو مش متسطّب بيسطّبه لوحده (unattended) بباسورد عشوائي لليوزر `postgres`
   (بيتحفظ في `C:\DrBa7r\config\postgres-superuser.txt`). وبعدين يعمل يوزر `drba7r` بباسورد عشوائي وداتابيز `drba7r` بتاعته.
3. ينسخ `app` و `runtime` و `tools` و `installer` و `frontend` لـ `C:\DrBa7r`، ويعمل `config` و `backups` و `logs`.
4. يكتب `C:\DrBa7r\config\.env`: `DATABASE_URL`، و `JWT_SECRET` (64 حرف عشوائي)، و `JWT_EXPIRES_IN=12h`، و `NODE_ENV=production`، و `PORT`، و `ADMIN_USERNAME` / `ADMIN_PASSWORD` (لأول تشغيل بس)، و `BACKUP_DIR`، و `BACKUP_COPY_DIR`، و `PG_BIN_DIR`، و `FRONTEND_DIR`، و `WEB_PORT`
   (كل مفتاح في سطر لوحده، `KEY='value'`).
   فولدر `config` (وفولدر `backups`) **مقفول على Administrators و SYSTEM بس**.
   وعلى طول **يقرا الملف تاني** بنفس الطريقة اللي الخدمة بتقراه بيها (`node.exe` + `app\scripts\check-env.js`) **قبل ما يعمل الخدمة**:
   لو مفتاح ناقص بيقف برسالة `... is NOT readable as written` وبيطبع **أسامي المفاتيح بس** (عمره ما يطبع قيمة).
5. يعمل خدمة Windows اسمها `DrBa7r` (بـ WinSW): بتشغّل `runtime\node\node.exe app\scripts\start.js`، بتقوم مع الويندوز، وبترجع تقوم لوحدها لو وقعت، واللوجات في `C:\DrBa7r\logs`.
6. يستنى `GET /health` لحد 120 ثانية. لو تمام: **يشيل `ADMIN_PASSWORD` من `.env`** ويقرا الملف تاني يتأكد إنه سليم.
   من هنا السيستم **متسطّب وشغال**: أي حاجة تقع في 7 و 8 بتبقى **تحذير** (WARN) فيه تعمل إيه بإيدك، مش `INSTALL FAILED`.
7. مع `-AllowNetwork`: قواعد الـ Firewall + يطبع IP الجهاز.
8. أول باك أب (`backup-now.ps1`)، واختصار على الـ Desktop اسمه **DrBa7r ERP** بيفتح `http://localhost:8080`
   (أو بورت الـ API لو مفيش فرونت)، وملخص فيه الروابط واسم مدير النظام وفولدرات النسخ.

> لو التسطيب وقع **بعد** ما كتب `.env` (خطوة 4): **متشغّلش `install.ps1` تاني** (هيقف عند `already installed`). كمّل بإيدك: القسم 9 تحت.

كل حاجة بتتكتب في `C:\DrBa7r\logs\install-<التاريخ>.log` (من غير أي باسورد).

### الفولدرات عند العميل

```text
C:\DrBa7r\
  app\            dist, generated, prisma, prisma.config.ts, package.json, scripts, node_modules
  runtime\node\   node.exe (Node 22 portable)
  tools\          DrBa7r.exe (WinSW) + DrBa7r.xml (إعدادات الخدمة)
  frontend\       الفرونت المبني (لو موجود)
  installer\      install / backup-now / restore / uninstall
  config\.env     الإعدادات والأسرار (Administrators + SYSTEM بس)
  backups\        الباك أب (BACKUP_DIR)
  logs\           لوجات الخدمة والتسطيب والتحديث
  VERSION
```

### start.js بيعمل إيه (كل مرة الخدمة بتقوم)

نفس اللي الـ Dockerfile بيعمله بالظبط، بس بـ Node: يقرا `C:\DrBa7r\config\.env` ←
`prisma migrate deploy` ← `seed-admin.js` (يعمل مدير النظام **بس لو مفيش ولا يوزر**) ←
`backfill-journal.js` ← يشغّل الـ API (والفرونت على `WEB_PORT`). أي خطوة تفشل ← يخرج بـ error والخدمة تحاول تاني بعد 10 ثواني.

---

## 4. بعد التسطيب على طول

1. افتح الاختصار **DrBa7r ERP** على الـ Desktop، وادخل باسم مدير النظام والباسورد.
2. اعمل **مستخدم مدير نظام تاني** (احتياطي لو حد نسي الباسورد).
3. كمّل **قايمة التسليم** اللي تحت.

---

## 5. الباك أب والاسترجاع

- السيستم بياخد باك أب **لوحده** كل يوم (بعد ما يقوم بدقيقة، وبعدين كل ساعة يتأكد): `C:\DrBa7r\backups\drba7r-YYYY-MM-DD-HHmm.dump`، ونسخة في `BACKUP_COPY_DIR`. بيحتفظ بآخر 30 يوم + أول نسخة من كل شهر لمدة سنة.
- **باك أب دلوقتي** (PowerShell كـ Administrator):

  ```powershell
  powershell -ExecutionPolicy Bypass -File C:\DrBa7r\installer\backup-now.ps1
  ```

- **استرجاع نسخة** (بيمسح الداتابيز الحالية ويحط النسخة مكانها؛ بيطلب تكتب `YES`، وبياخد نسخة أمان الأول في `backups\safety-before-restore-….dump`):

  ```powershell
  powershell -ExecutionPolicy Bypass -File C:\DrBa7r\installer\restore.ps1 -File C:\DrBa7r\backups\drba7r-2026-12-08-0300.dump
  ```

  بعدها ادخل بمدير النظام وافتح **فحص السلامة** (`GET /accounts/integrity`): لازم يقول `ok`.

- **شيل الخدمة** (الداتا والنسخ والإعدادات بيفضلوا):

  ```powershell
  powershell -ExecutionPolicy Bypass -File C:\DrBa7r\installer\uninstall.ps1
  ```

---

## 6. قايمة التسليم (قبل ما تمشي من عند العميل)

| ✔ | البند |
|---|-------|
| ☐ | الـ tests الأوتوماتيك عدّت على الإصدار ده (`npm test` و `npm run test:e2e`) |
| ☐ | مدير النظام باسمه وباسورد قوي، و `JWT_SECRET` عشوائي (التسطيب بيعمله لوحده) |
| ☐ | إعدادات الشركة (الاسم، واللوجو، والرقم الضريبي) اتكتبت |
| ☐ | المستخدمين اتعملوا بأدوارهم وفروعهم (ومدير نظام تاني احتياطي) |
| ☐ | الأصناف والأرصدة الافتتاحية اتستوردت من Excel، وفحص السلامة `ok` |
| ☐ | أول باك أب اتعمل، والنسخة التانية وصلت الفولدر البراني |
| ☐ | جرّبنا استرجاع نسخة مرة واحدة (باك أب متجرّبش = مش موجود) |
| ☐ | قفلنا اللابتوب وفتحناه: السيستم قام لوحده |

---

## 7. مشاكل معتادة

| المشكلة | الحل |
|---------|------|
| `running scripts is disabled on this system` | اكتب الأمر زي ما هو: `powershell -ExecutionPolicy Bypass -File ...` |
| `Run this script as Administrator` | افتح PowerShell بـ كليك يمين > **Run as administrator** |
| `already installed: use update.ps1` | السيستم متسطّب قبل كده. `install.ps1` مش بيكتب فوق تسطيبة أبدًا: التحديث بـ `update.ps1`. لو التسطيب اللي فات **وقع في النص**: القسم 9 |
| `... .env is NOT readable as written` | باج في `install.ps1` (الملف اتكتب غلط). **الخدمة متعملتش ومحدش اشتغل والداتابيز لسه فاضية**: ابعت `logs\install-*.log` للمطوّر، و"البداية من الأول" (القسم 8) آمنة هنا |
| `INSTALL FAILED` وبعدها `do NOT run install.ps1 again` | الإعدادات اتكتبت واتأكد منها، والخدمة وقعت بعدها: القسم 9 |
| `Port 3000 is used by another program` | برنامج تاني ماسك البورت: اعرفه بـ `netstat -ano \| findstr :3000`، أو سطّب بـ `-Port 3001` (وابني الفرونت بنفس البورت) |
| `Port 5432 is used by another program` | فيه PostgreSQL تاني (نسخة قديمة؟) شغال على 5432: وقّفه أو شيله الأول |
| `The PostgreSQL installer failed` | شوف `%TEMP%\install-postgresql.log` |
| `Can not log in to PostgreSQL as "postgres"` | باسورد `postgres` غلط (لما PostgreSQL 17 يكون متسطّب قبل كده) |
| `The database "drba7r" already exists` | فيه داتابيز من تسطيبة قديمة: السكريبت مش بيمسح داتا أبدًا. شوف "البداية من الأول" تحت (على جهاز تجربة بس) |
| الخدمة مش بتقوم / `/health` مش بيرد | اللوجات في `C:\DrBa7r\logs\`: `DrBa7r.out.log` و `DrBa7r.err.log` (رسايل `[start]` بتقول أنهي خطوة وقعت) و `DrBa7r.wrapper.log`. اتأكد إن خدمة `postgresql-x64-17` شغالة (`services.msc`) |
| حد نسي باسورد مدير النظام | مستخدم مدير نظام تاني يغيّره من شاشة المستخدمين (عشان كده بنعمل مدير احتياطي يوم التسليم) |
| النسخة التانية فشلت (تحذير أحمر في الـ Dashboard) | الفولدر مش موجود / الفلاشة مش متوصلة / مفيش مساحة. صلّح الفولدر واعمل `backup-now.ps1` |
| جهاز تاني مش شايف السيستم | التسطيب بـ `-AllowNetwork`؟ الشبكة **Private** (Settings > Network)؟ الفرونت مبني بـ IP الجهاز (مش `localhost`)؟ |
| فك الـ zip فشل (مسار طويل) | فكّه في فولدر قصير زي `C:\DrBa7r-setup` |

**اللوجات كلها في `C:\DrBa7r\logs\`:** `install-*.log` (التسطيب)، `DrBa7r.*.log` (الخدمة: الـ API والـ migrations والباك أب)، `backup-now-*.log`، `restore-*.log`، `uninstall-*.log`.

---

## 8. البداية من الأول (جهاز تجربة / VM بس!)

ده **بيمسح كل الداتا**. متعملوش عند عميل شغال.

1. اقرا باسورد `postgres` من `C:\DrBa7r\config\postgres-superuser.txt` (قبل ما تمسح الفولدر).
2. `powershell -ExecutionPolicy Bypass -File C:\DrBa7r\installer\uninstall.ps1`
3. امسح الداتابيز واليوزر:

   ```powershell
   & 'C:\Program Files\PostgreSQL\17\bin\psql.exe' -U postgres -h localhost -c "DROP DATABASE IF EXISTS drba7r WITH (FORCE)" -c "DROP ROLE IF EXISTS drba7r"
   ```

4. امسح فولدر `C:\DrBa7r` (والاختصار من الـ Desktop).
5. شغّل `install.ps1` تاني من غير `-PostgresInstaller` (PostgreSQL لسه متسطّب: هيسألك على باسورد `postgres`).

---

## 9. لو التسطيب وقع بعد ما كتب الإعدادات (install failed after writing .env)

الحالة: `install.ps1` كتب `C:\DrBa7r\config\.env` وبعدين وقع (مثلًا `The system did not answer http://localhost:3000/health in 120 seconds`).
**متشغّلش `install.ps1` تاني** (هيقف عند `already installed`)، **ومتعملش "البداية من الأول" عند عميل**: كمّل الخطوات اللي فاضلة بإيدك.
كل الأوامر في **PowerShell كـ Administrator**، ومنسوخة من الملف ده أو من المتصفح (مش من الواتساب: بيشيل `*` و `_`).

> اللي حصل في أول تسطيبة حقيقية (قبل التصليح ده): كل الإعدادات اتكتبت **جوه سطر الكومنت الأول** (`# ...`) فالخدمة مالقتش
> `DATABASE_URL` (`[start] FAILED: DATABASE_URL is missing in C:\DrBa7r\config\.env` في `logs\DrBa7r.err.log`). اتصلّح في
> `install.ps1`، والتسطيب دلوقتي بيتأكد من الملف قبل ما يعمل الخدمة. الخطوات دي لأي وقعة بعد كتابة الإعدادات.

1. **اعرف الخدمة وقعت ليه:** آخر سطور `C:\DrBa7r\logs\DrBa7r.err.log` (سطور `[start] FAILED: ...` بتقول أنهي خطوة).

   ```powershell
   Get-Content C:\DrBa7r\logs\DrBa7r.err.log -Tail 30
   ```

2. **اتأكد من مفاتيح `.env` (الأسامي بس، من غير القيم: الملف فيه كل الباسوردات).**
   من الإصدار ده وطالع (فيه `app\scripts\check-env.js`، نفس الفحص اللي التسطيب بيعمله):

   ```powershell
   & C:\DrBa7r\runtime\node\node.exe C:\DrBa7r\app\scripts\check-env.js C:\DrBa7r\config\.env DATABASE_URL JWT_SECRET JWT_EXPIRES_IN NODE_ENV PORT BACKUP_DIR PG_BIN_DIR FRONTEND_DIR WEB_PORT
   ```

   لازم يقول `ok: 9 required keys set`. (من غير فرونت: شيل `FRONTEND_DIR WEB_PORT` من الأمر، ويقول `ok: 7 required keys set`.)
   على zip **أقدم** (مفيهوش `check-env.js`): نفس القارئ بتاع الخدمة (`dotenv`)، بيطبع الأسامي بس:

   ```powershell
   cd C:\DrBa7r\app
   & C:\DrBa7r\runtime\node\node.exe -e "console.log(Object.keys(require('dotenv').parse(require('fs').readFileSync('C:/DrBa7r/config/.env'))).join(', '))"
   ```

   المفاتيح الكاملة (12): `DATABASE_URL, JWT_SECRET, JWT_EXPIRES_IN, NODE_ENV, PORT, ADMIN_USERNAME, ADMIN_PASSWORD, BACKUP_DIR, BACKUP_COPY_DIR, PG_BIN_DIR, FRONTEND_DIR, WEB_PORT`
   (`ADMIN_PASSWORD` بس لحد ما الخدمة تقوم أول مرة؛ `FRONTEND_DIR` و `WEB_PORT` بس لو فيه فرونت).
   **متطبعش الملف نفسه على الشاشة** (`Get-Content .env` / `type`): فيه كل الأسرار.

3. **لو مفاتيح ناقصة:** افتح الملف في Notepad من نفس الـ PowerShell (عشان يبقى Administrator): `notepad C:\DrBa7r\config\.env`.
   كل `KEY='value'` لازم يبقى **في سطر لوحده** في أول السطر. أي سطر بيبدأ بـ `#` كومنت وكل اللي بعده بيتشال.
   **متغيّرش أي قيمة**: بس افصل كل مفتاح في سطر. احفظ (Notepad بيحفظ UTF-8)، وارجع للخطوة 2.

4. **شغّل الخدمة واستنى `/health`** (غيّر `3000` لو سطّبت بـ `-Port` تاني):

   ```powershell
   Restart-Service DrBa7r
   Invoke-RestMethod http://localhost:3000/health
   ```

   لازم يرجع `status` = `ok` (أول تشغيل ممكن ياخد دقيقة: الـ migrations ومدير النظام). لو لسه بيقع: الخطوة 1.

5. **ادخل بمدير النظام** من المتصفح (اسمه وباسورده اللي اتكتبوا وقت التسطيب): أول تشغيل عمله من `ADMIN_USERNAME` / `ADMIN_PASSWORD`.

6. **شيل `ADMIN_PASSWORD` من `.env`** (بعد ما تتأكد إن الدخول شغال)، بنفس الدالة اللي التسطيب بيستخدمها:

   ```powershell
   Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
   . C:\DrBa7r\installer\common.ps1
   Remove-EnvKey -Path C:\DrBa7r\config\.env -Key ADMIN_PASSWORD
   ```

   (أو امسح السطر بإيدك من Notepad.) وبعدين الخطوة 2 تاني ولازم تقول `ok`. مش محتاج Restart.

7. **لو التسطيب كان بـ `-AllowNetwork`:** قواعد الـ Firewall (مرة لكل بورت):

   ```powershell
   New-NetFirewallRule -DisplayName 'DrBa7r ERP (TCP 3000)' -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private
   New-NetFirewallRule -DisplayName 'DrBa7r ERP (TCP 8080)' -Direction Inbound -Protocol TCP -LocalPort 8080 -Action Allow -Profile Private
   ```

8. **أول باك أب:** لازم يقول `Backup OK` (و `Second copy OK` لو فيه `BACKUP_COPY_DIR`):

   ```powershell
   powershell -ExecutionPolicy Bypass -File C:\DrBa7r\installer\backup-now.ps1
   ```

9. **اختصار الـ Desktop** (لكل المستخدمين؛ `8080` = الفرونت، أو بورت الـ API لو مفيش فرونت):

   ```powershell
   Set-Content -LiteralPath 'C:\Users\Public\Desktop\DrBa7r ERP.url' -Value "[InternetShortcut]`r`nURL=http://localhost:8080/" -Encoding ASCII
   ```

10. **اتأكد:** `services.msc` ← `DrBa7r` حالتها **Running** و Startup type **Automatic**؛ اقفل الجهاز وافتحه والسيستم يقوم لوحده؛
    وكمّل **قايمة التسليم** (القسم 6).
