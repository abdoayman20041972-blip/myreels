# خادم cobalt داخل الهاتف عبر Termux — مع تشغيل مستمر

تشغيل الخادم على الهاتف نفسه يعني: سرعة استجابة، لا استضافة خارجية، ولا إنترنت لازم
للخادم (يستخدمه التطبيق عبر `127.0.0.1:9000`).

> المتطلبات: هاتف أندرويد + مساحة بضع مئات من الميغابايت + الإنترنت لأول تثبيت فقط.

## 1) تثبيت Termux

ثبّت **Termux من F-Droid** فقط (نسخة متجر Google Play قديمة وغير مدعومة):
<https://f-droid.org/packages/com.termux/>

## 2) تثبيت cobalt من المصدر

داخل Termux:

```bash
pkg update && pkg upgrade
pkg install nodejs git

# مدير الحزم pnpm (cobalt مشروع monorepo يستخدمه)
corepack enable            # إن لم يعمل: npm install -g pnpm@9

# نسخ المشروع وبناء خادم الـ API
git clone https://github.com/imputnet/cobalt ~/cobalt
cd ~/cobalt
pnpm install

# تجربة يدوية: شغّل الخادم (يتوقف بإغلاق Termux أو Ctrl+C)
API_URL=http://127.0.0.1:9000/ pnpm --filter @imput/cobalt-api start
```

إن ظهر سطر يشبه `cobalt api is listening on port 9000` فكل شيء تمام.
اختبر من متصفح هاتفك: `http://127.0.0.1:9000/` — سيرد برسالة JSON.

> نسخة Node المطلوبة 18.17 أو أحدث (حزمة Termux الرسمية أحدث من ذلك).
> التحديثات: `cd ~/cobalt && git pull && pnpm install` ثم أعد التشغيل.

## 3) التشغيل المستمر (لا يتوقف مع إغلاق التطبيق)

أمر واحد يمنع أندرويد من قتل العملية:

```bash
termux-wake-lock
```

وامنح Termux استثناءً من تحسين البطارية:
إعدادات أندرويد ← التطبيقات ← Termux ← البطارية ← **بلا قيود**.

## 4) البدء التلقائي عند إعادة تشغيل الهاتف

ثبّت تطبيق **Termux:Boot** من F-Droid (نفس مصدر Termux):
<https://f-droid.org/packages/com.termux.boot/>

ثم:

```bash
mkdir -p ~/.termux/boot
cp /path/to/this/folder/start-cobalt.sh ~/.termux/boot/start-cobalt.sh
chmod +x ~/.termux/boot/start-cobalt.sh
```

(إن نسخت الملف يدويًا تأكد أنه بصيغة Unix LF وليس CRLF.)

بعد كل إعادة تشغيل للهاتف سيبدأ الخادم تلقائيًا خلال ثوانٍ. السجل في:
`~/cobalt-server.log`.

## 5) ربطه بـ MyReels

افتح: **الإعدادات ← مركز التنزيل ← تبويب «الخوادم» ← «إضافة خادم Termux المحلي»**
(أو اكتب يدويًا: `127.0.0.1:9000`).

إن ظهرت رسالة «خادم cobalt المحلي لا يعمل» فمعناها أن الخادم غير مشغّل — افتح Termux
وتأكد من خطوة 2 أو أن سكربت الإقلاع في مكانه.

## حل سريع للمشاكل

| المشكلة | الحل |
|---|---|
| `command not found: pnpm` | `corepack enable` أو `npm install -g pnpm@9` |
| الخادم يموت بعد فترة | `termux-wake-lock` + استثناء البطارية (خطوة 3) |
| لا يبدأ بعد إعادة التشغيل | تأكد من تثبيت Termux:Boot وصلاحيات +x للسكربت |
| `EADDRINUSE` | الخادم يعمل بالفعل — لا تعد تشغيله مرتين |
| فشل `pnpm install` | `pkg install python build-essential` ثم أعد المحاولة (بعض الاعتماديات تُبنى محليًا) |
