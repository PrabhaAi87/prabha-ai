
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");

admin.initializeApp();

const db = admin.firestore();

const OWNER_UID = "CqpAg8IjheQS760k8jIwoZaowTK2";
const REGION = "us-central1";

function requireAuth(request) {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Please log in first.");
  }
}

exports.tapCoin = onCall(
  { region: REGION },
  async (request) => {
    requireAuth(request);

    const uid = request.auth.uid;
    const isOwner = uid === OWNER_UID;
    const reward = isOwner ? 100 : 1;

    const userRef = db.collection("users").doc(uid);
    const now = Date.now();

    try {
      const result = await db.runTransaction(async (tx) => {
        const snap = await tx.get(userRef);
        const data = snap.exists ? snap.data() : {};

        const lastTap = Number(data.lastTapAt || 0);

        // Server-side tap cooldown.
        if (now - lastTap < 1000) {
          throw new HttpsError(
            "resource-exhausted",
            "Please wait before tapping again."
          );
        }

        const oldBalance = Number(data.balance || 0);

        if (!Number.isFinite(oldBalance) || oldBalance < 0) {
          throw new HttpsError(
            "failed-precondition",
            "Invalid wallet balance."
          );
        }

        const newBalance = oldBalance + reward;

        tx.set(userRef, {
          name: data.name || request.auth.token.name || "Member",
          email: request.auth.token.email || "",
          balance: newBalance,
          totalTaps: Number(data.totalTaps || 0) + 1,
          lastTapAt: now,
          updatedAt: admin.firestore.FieldValue.serverTimestamp()
        }, { merge: true });

        return {
          success: true,
          reward,
          balance: newBalance
        };
      });

      return result;

    } catch (error) {
      if (error instanceof HttpsError) throw error;

      console.error("tapCoin error:", error);

      throw new HttpsError(
        "internal",
        "Unable to process tap. Please try again."
      );
    }
  }
);

exports.getOwnerFinance = onCall(
  { region: REGION },
  async (request) => {
    requireAuth(request);

    if (request.auth.uid !== OWNER_UID) {
      throw new HttpsError(
        "permission-denied",
        "Owner access only."
      );
    }

    try {
      const ownerRef = db.collection("users").doc(OWNER_UID);
      const financeRef = db.collection("ownerFinance").doc("summary");

      const [ownerSnap, financeSnap, usersCount] =
        await Promise.all([
          ownerRef.get(),
          financeRef.get(),
          db.collection("users").count().get()
        ]);

      const owner = ownerSnap.exists ? ownerSnap.data() : {};
      const finance = financeSnap.exists ? financeSnap.data() : {};

      return {
        success: true,
        revenue: Number(finance.revenue || 0),
        ownerCoins: Number(owner.balance || 0),
        commission: Number(finance.commission || 0),
        gst: Number(finance.gst || 0),
        salary: Number(finance.salary || 0),
        totalUsers: usersCount.data().count
      };

    } catch (error) {
      if (error instanceof HttpsError) throw error;

      console.error("getOwnerFinance error:", error);

      throw new HttpsError(
        "internal",
        "Unable to load owner finance."
      );
    }
  }
);
                    
