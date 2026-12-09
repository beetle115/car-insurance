# 新版（/v2）上線前要做的兩件設定

## 1. Firestore 規則：加入下面這段

在 Firebase 主控台 › Firestore › 規則，把這段貼在 `match /databases/{database}/documents {` 裡面（和 `car_insurances` 同一層），再按「發布」。
用到的 `signedIn()`、`isOwner()`、`isMember()` 是現有規則裡已經有的函式。

```
    // 新舊版選擇（每個人只能讀寫自己的；老闆可以看全部做統計）
    match /userPrefs/{uid} {
      allow read, write: if signedIn() && request.auth.uid == uid;
      allow read: if isOwner();
    }
    // 使用紀錄、切回舊版的原因：大家只能新增自己的，只有老闆能讀
    match /usage/{id} {
      allow create: if isMember() && request.resource.data.uid == request.auth.uid;
      allow read: if isOwner();
    }
    match /uiFeedback/{id} {
      allow create: if isMember() && request.resource.data.uid == request.auth.uid;
      allow read: if isOwner();
    }
    // 手機推播訂閱：每個人只能管自己的裝置
    match /pushSubs/{id} {
      allow create: if isMember() && request.resource.data.uid == request.auth.uid
                    && request.resource.data.email == request.auth.token.email;
      allow update: if isMember() && resource.data.uid == request.auth.uid
                    && request.resource.data.uid == request.auth.uid
                    && request.resource.data.email == request.auth.token.email;
      allow read, delete: if signedIn() && resource.data.uid == request.auth.uid;
    }
```

`config/ui`（試用開關、全部切到新版）沿用現有 `config` 的規則：成員可讀、老闆可寫。
`secrets/*`（推播金鑰、排程狀態）不要開任何規則，只給後台用。

規則沒加之前：新版的建檔、清單、續保都能用，但新舊版選擇只記在這台裝置、使用統計讀不到、手機推播開不起來。

## 2. Vercel 環境變數（手機推播用）

Vercel › 專案 › Settings › Environment Variables，新增：

| 名稱 | 內容 |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT` | Firebase 主控台 › 專案設定 › 服務帳戶 › 「產生新的私密金鑰」下載的 JSON 檔，整份內容貼上 |
| `CRON_SECRET` | 隨便一串 20 字以上的英數字（防止別人觸發每日推播） |

存好後重新部署一次。推播金鑰（VAPID）會在第一次有人開推播時自動產生，存在 Firestore `secrets/vapid`。

每日推播由 `vercel.json` 的 cron 在 UTC 01:00（台灣 9:00）觸發；Hobby 方案的 cron 會在那個小時內的某個時間執行。

## 3. 保單照片另外存（2026-12-09，加快載入）

照片從 `car_insurances` 搬到 `recordPhotos/{客戶資料 id}`（`{ team, photos, updatedAt }`），客戶資料只記 `photoCount`。規則加這段：

```
    match /recordPhotos/{id} {
      allow read, delete: if isOwner() || canUseTeam(resource.data.team);
      allow create: if isOwner() || canUseTeam(request.resource.data.team);
      allow update: if (isOwner() || canUseTeam(resource.data.team))
                    && (isOwner() || canUseTeam(request.resource.data.team));
    }
```

`photoBackup/*`（搬家前的原始資料備份）不要開任何規則，只給後台用。搬家由老闆在新版「設定 › 老闆專用 › 照片搬家」執行，可重複執行。
