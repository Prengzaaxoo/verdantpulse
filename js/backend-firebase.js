// ตัวเชื่อมต่อ Firebase (Authentication + Realtime Database)
const V = "13.5.1";
const CDN = `https://www.gstatic.com/firebasejs/${V}`;

export async function createFirebaseBackend(config, emu) {
  const [A, U, D] = await Promise.all([
    import(`${CDN}/firebase-app.js`),
    import(`${CDN}/firebase-auth.js`),
    import(`${CDN}/firebase-database.js`),
  ]);
  const app = A.initializeApp(config);
  const auth = U.getAuth(app);
  const db = D.getDatabase(app);
  if (emu) {
    U.connectAuthEmulator(auth, emu.authUrl, { disableWarnings: true });
    D.connectDatabaseEmulator(db, emu.dbHost, emu.dbPort);
  }
  auth.languageCode = "th";

  let offset = 0;
  D.onValue(D.ref(db, ".info/serverTimeOffset"), (s) => { offset = s.val() || 0; });

  const root = D.ref(db);
  return {
    kind: "firebase",
    dbUrl: emu ? `http://${emu.dbHost}:${emu.dbPort}` : config.databaseURL,
    TS: D.serverTimestamp(),
    now: () => Date.now() + offset,
    key: () => D.push(root).key,
    onAuth: (cb) => U.onAuthStateChanged(auth, (u) => cb(u ? { uid: u.uid, email: u.email, name: u.displayName } : null)),
    signIn: (email, pw) => U.signInWithEmailAndPassword(auth, email, pw),
    async signUp(name, email, pw) {
      const c = await U.createUserWithEmailAndPassword(auth, email, pw);
      await U.updateProfile(c.user, { displayName: name });
    },
    signOut: () => U.signOut(auth),
    resetPassword: (email) => U.sendPasswordResetEmail(auth, email),
    async changePassword(oldPw, newPw) {
      const u = auth.currentUser;
      await U.reauthenticateWithCredential(u, U.EmailAuthProvider.credential(u.email, oldPw));
      await U.updatePassword(u, newPw);
    },
    watch(path, cb, onErr, opt = {}) {
      let q = D.ref(db, path);
      if (opt.last) q = D.query(q, D.orderByKey(), D.limitToLast(opt.last));
      return D.onValue(q, (s) => cb(s.val()), (e) => (onErr ? onErr(e) : console.warn(path, e.message)));
    },
    update: (changes) => D.update(root, changes),
    // สร้างบัญชีให้ ESP32 ผ่าน app ตัวที่สอง เจ้าของจึงไม่หลุดจากระบบ
    async createDeviceAccount(email, pw) {
      const second = A.initializeApp(config, "device-" + Date.now());
      try {
        const a2 = U.initializeAuth(second, { persistence: U.inMemoryPersistence });
        if (emu) U.connectAuthEmulator(a2, emu.authUrl, { disableWarnings: true });
        const c = await U.createUserWithEmailAndPassword(a2, email, pw);
        return c.user.uid;
      } finally {
        await A.deleteApp(second);
      }
    },
  };
}
