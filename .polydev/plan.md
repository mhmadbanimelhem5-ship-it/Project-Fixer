# خطة الإصلاح — الدفعة الأولى (Batch 1): F-01, F-03, F-05, F-06

## نطاق العمل
الدفعة الأولى فقط، وفقًا للموافقة الصريحة من المستخدم. لا يتم لمس الدفعات 2 و 3 و 4.

## F-01 — Vault and guardian packages must be atomic
**الملف:** `artifacts/api-server/src/lib/keyStore.ts`  
**الدالة:** `storeSealedVault`  
**المشكلة:** حالياً يتم `delete` ثم `insert` لل guardian packages خارج أي Transaction. إذا فشل `insert` بعد `delete`، تبقى الحزم محذوفة دون إعادة إدراجها.  
**التعديل:** غلف العملية بأكملها (upsert لـ `sealedVaultsTable` + delete + insert لـ `guardianPackagesTable`) داخل `db.transaction(async (tx) => { ... })`. إذا فشل أي جزء، يتم rollback كامل العملية.  
**الاختبار:** اختبار أن الفشل أثناء insert guardian packages يؤدي إلى rollback لـ delete أيضاً (إذا كان ניתן للتحقق بدون DB حقيقي).

## F-03 — PIN reset votes must not overwrite previous decisions
**الملف:** `artifacts/api-server/src/lib/pinResetStore.ts`  
**الدالة:** `recordGuardianDecision`  
**المشكلة:** حالياً يتم `update` بدون التحقق من أن `decision IS NULL`. يمكن overwriting تصويت سابق.  
**التعديل:** أضف `isNull(absenceGuardianDecisionsTable.decision)` إلى where clause. استخدم `.returning()` للتحقق من أن صف واحد فقط تم تحديثه. إذا لم يتم تحديث أي صف (لأن القرار موجود مسبقاً)، أرجع خطأ أو boolean يشير إلى أن التصويت لم يتم تسجيله.  
**الاختبار:** اختبار أن التصويت الثاني لنفس guardian يُرفض. اختبار concurrency.

## F-05 — State transitions must be conditional
**الملفات:** `artifacts/api-server/src/lib/absenceStore.ts` و `artifacts/api-server/src/lib/pinResetStore.ts`  
**الدوال:**
- `absenceStore.completeAbsenceRequest` — حالياً لا يتحقق من الحالة الحالية. أضف where للتحقق من أن الحالة هي `pending_guardian_vote` قبل الانتقال إلى `guardian_approved`/`guardian_rejected`.
- `absenceStore.startGuardianVote` — لديه conditional بالفعل، لكنه لا يتحقق من affected rows. أضف `.returning()` للتحقق.
- `pinResetStore.startGuardianVote` — لا يوجد conditional. أضف where للتحقق من أن الحالة الحالية تسمح بالانتقال.
- `pinResetStore.completePinResetRequest` — لا يوجد conditional. أضف where للتحقق من الحالة الحالية.  
**التعديل:** أضف conditional updates باستخدام `and(eq(status, expectedStatus), ...)` واستخدم `.returning()` أو affected-row check.  
**الاختبار:** اختبار أن الانتقال من حالة غير متوقعة يفشل. اختبار أن terminal state لا يمكن overwritingها.

## F-06 — Do not return voting tokens that were not persisted
**الملفات:** `artifacts/api-server/src/lib/absenceStore.ts` و `artifacts/api-server/src/lib/pinResetStore.ts`  
**الدالة:** `createGuardianDecisionSlots` (في كلا الملفين)  
**المشكلة:** يستخدم `onConflictDoNothing` — إذا كان هناك سجل موجود، يتم تجاهل الإدراج ولكن التوكن لا يزال يُضاف إلى `tokenMap` ويُرجع، رغم أنه لم يُ persisted في قاعدة البيانات.  
**التعديل:** بعد `onConflictDoNothing`، استرجع السجل الفعلي من قاعدة البيانات للتأكد من أن التوكن المُرجع هو نفسه الموجود في DB. إذا كان هناكConflict ولم يتم إدراج سجل جديد، استخدم التوكن الموجود بالفعل في DB (أو أرجع خطأ إذا كان يجب أن يكون هناك توكن جديد).  
**الاختبار:** اختبار أن التوكن المُرجع يطابق السجل في DB. اختبار duplicate guardian emails.

## قيود العمل
- لا تعديل على Batch 2, 3, 4.
- لا Commit, Push, Deploy.
- لا تغيير في schema أو business logic beyond ما هو موضح أعلاه.
- الحفاظ على جميع إصلاحات XSS السابقة.
- guardian tienen voting authority فقط، beneficiary هو من يستلم الخزنة — لا تغيير في هذه الصلاحيات.

## نتائج متوقعة
- 4 ملفات معدلة (keyStore.ts, pinResetStore.ts, absenceStore.ts).
- اختبارات مضافة لكل finding.
- typecheck ناجح.
- تقرير نهائي مع diff والنتائج.