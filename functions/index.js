/**
 * Space Shift Crew push sender.
 *
 * NOT DEPLOYED YET - deployment is a separate step. Deploy with the
 * Firebase CLI (`firebase deploy --only functions`) after running
 * `npm install` in this folder.
 *
 * Trigger: a new document in the `notifications` collection (written by
 * the app's createNotification helper) sends an FCM push to the intended
 * recipient(s), respecting each recipient's per-type notification prefs.
 *
 * Notification documents written by the app look like:
 *   { audience: "owner" | "crew" | "all", recipientUid: string | null,
 *     title, body, jobId, type, createdAt, authorId, actorUid }
 * Missing notificationPrefs (or a missing entry for the type) means ON;
 * only an explicit `false` for that type skips sending. A user is never
 * notified about their own action (the author is excluded).
 */

const admin = require("firebase-admin");
const { onDocumentCreated } = require("firebase-functions/v2/firestore");

admin.initializeApp();

const OWNER_EMAIL = "readytospaceshift@gmail.com";
const INVALID_TOKEN_CODES = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
]);

function isOwnerUser(user) {
  if (!user) return false;
  if (user.isOwner === true) return true;
  if (user.role === "owner") return true;
  return (user.email || "").toLowerCase() === OWNER_EMAIL;
}

async function loadUser(db, uid) {
  const snap = await db.collection("users").doc(uid).get();
  if (!snap.exists) return null;
  return { uid: snap.id, ...snap.data() };
}

exports.sendPushOnNotification = onDocumentCreated(
  "notifications/{notificationId}",
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const notification = snap.data() || {};
    const db = admin.firestore();
    const title = notification.title || "Space Shift Crew";
    const body = notification.body || notification.message || "";
    const type = notification.type || "general";
    const jobId = notification.jobId || "";
    const authorUid = notification.actorUid || notification.authorId || null;

    // Resolve the recipient uids from audience / recipientUid.
    let recipientUids = [];
    if (notification.recipientUid) {
      recipientUids = [notification.recipientUid];
    } else if (notification.audience === "owner") {
      const byEmail = await db.collection("users").where("email", "==", OWNER_EMAIL).get();
      const byRole = await db.collection("users").where("role", "==", "owner").get();
      recipientUids = [...byEmail.docs, ...byRole.docs].map((d) => d.id);
    } else if (notification.audience === "crew" || notification.audience === "all") {
      const all = await db.collection("users").get();
      recipientUids = all.docs
        .map((d) => ({ uid: d.id, ...d.data() }))
        .filter((u) => notification.audience === "all" || !isOwnerUser(u))
        .map((u) => u.uid);
    }

    // Never notify a user about their own action.
    recipientUids = [...new Set(recipientUids)].filter((uid) => uid && uid !== authorUid);

    const result = { recipients: recipientUids.length, sent: 0, failed: 0, skipped: [] };

    for (const uid of recipientUids) {
      const user = await loadUser(db, uid);
      if (!user) {
        result.skipped.push({ uid, reason: "no-user" });
        continue;
      }

      const prefs = user.notificationPrefs || {};
      if (prefs[type] === false) {
        result.skipped.push({ uid, reason: "pref-off" });
        continue;
      }

      const tokens = Array.isArray(user.fcmTokens) ? user.fcmTokens.filter(Boolean) : [];
      if (tokens.length === 0) {
        result.skipped.push({ uid, reason: "no-tokens" });
        continue;
      }

      const response = await admin.messaging().sendEachForMulticast({
        tokens,
        // Data-only payload (no `notification` block): the app's service worker
        // is the single display path and calls showNotification itself. Sending
        // a notification payload too made Chrome auto-display a second copy of
        // every alert. Title/body/icon ride in `data`; the SW reads them from
        // payload.data. notificationId lets the SW set a notification `tag`
        // so any duplicate delivery collapses instead of stacking.
        data: {
          title,
          body,
          type,
          jobId: String(jobId),
          notificationId: (event.params && event.params.notificationId) || "",
          icon: "https://readytospaceshift.github.io/Space-Shift-Crew/icon-192.png",
        },
        webpush: {
          headers: { Urgency: "high" },
        },
      });
      result.sent += response.successCount;
      result.failed += response.failureCount;

      const invalidTokens = [];
      response.responses.forEach((r, i) => {
        if (!r.success && r.error && INVALID_TOKEN_CODES.has(r.error.code)) {
          invalidTokens.push(tokens[i]);
        }
      });
      if (invalidTokens.length > 0) {
        const remaining = tokens.filter((t) => !invalidTokens.includes(t));
        await db.collection("users").doc(uid).update({ fcmTokens: remaining });
        result.invalidTokensRemoved = (result.invalidTokensRemoved || 0) + invalidTokens.length;
      }
    }

    await snap.ref.update({
      pushSentAt: admin.firestore.FieldValue.serverTimestamp(),
      pushResult: result,
    });
  }
);
