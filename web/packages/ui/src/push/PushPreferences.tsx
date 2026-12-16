import { useEffect, useState } from "react";

import { Button } from "../components/Button";
import { Card, CardHead } from "../components/Card";
import { Notice } from "../components/Notice";
import { SkeletonList } from "../components/Skeleton";

interface PushAPI {
  get<T>(path: string): Promise<T>;
  post<T>(path: string, body: unknown): Promise<T>;
  delete<T>(path: string, options: { body?: unknown }): Promise<T>;
}

const subscriptionEndpoint = "/push/subscriptions";
const workerPath = "/push-worker.js?v=1";

function supported() {
  return typeof window !== "undefined" && "serviceWorker" in navigator &&
    "PushManager" in window && "Notification" in window && window.isSecureContext;
}

function installed() {
  return (window.matchMedia?.("(display-mode: standalone)").matches ?? false)
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function publicKey(value: string) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  return Uint8Array.from(window.atob(padded), (char) => char.charCodeAt(0));
}

function waitForWorker(registration: ServiceWorkerRegistration): Promise<void> {
  if (registration.active?.state === "activated") return Promise.resolve();
  const worker = registration.installing ?? registration.waiting ?? registration.active;
  if (!worker) return Promise.reject(new Error("Layanan notifikasi belum aktif."));
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => finish(new Error("Layanan notifikasi belum aktif. Coba lagi.")), 8000);
    function finish(error?: Error) {
      window.clearTimeout(timer);
      worker?.removeEventListener("statechange", change);
      if (error) reject(error);
      else resolve();
    }
    function change() {
      if (worker?.state === "activated") finish();
      else if (worker?.state === "redundant") finish(new Error("Layanan notifikasi gagal dipasang."));
    }
    worker.addEventListener("statechange", change);
    change();
  });
}

export function RestorePush({ api, userId }: { api: PushAPI; userId: string }) {
  useEffect(() => {
    if (!supported() || !installed() || Notification.permission !== "granted" || !userId) return;
    let active = true;
    void (async () => {
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = await registration?.pushManager.getSubscription();
      if (active && subscription) await api.post(subscriptionEndpoint, subscription.toJSON());
    })().catch(() => undefined);
    return () => { active = false; };
  }, [api, userId]);
  return null;
}

export function PushPreferences({ api }: { api: PushAPI }) {
  const usable = supported() && installed();
  const [key, setKey] = useState("");
  const [subscription, setSubscription] = useState<PushSubscription | null>(null);
  const [loading, setLoading] = useState(usable);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!usable) return;
    let active = true;
    setLoading(true);
    setError("");
    void (async () => {
      const config = await api.get<{ public_key: string }>("/push/key");
      const registration = await navigator.serviceWorker.getRegistration("/");
      const current = await registration?.pushManager.getSubscription();
      if (active) {
        setKey(config.public_key);
        setSubscription(current ?? null);
      }
    })().catch((err: unknown) => {
      if (active) setError(err instanceof Error ? err.message : "Notifikasi belum dapat dimuat.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api, reload, usable]);

  async function toggle() {
    setBusy(true);
    setError("");
    try {
      if (subscription) {
        await api.delete(subscriptionEndpoint, { body: { endpoint: subscription.endpoint } });
        await subscription.unsubscribe();
        setSubscription(null);
        return;
      }
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setError("Izin notifikasi belum diberikan. Periksa izin aplikasi di pengaturan perangkat.");
        return;
      }
      const registration = await navigator.serviceWorker.register(workerPath, { scope: "/" });
      await waitForWorker(registration);
      const existing = await registration.pushManager.getSubscription();
      const next = existing ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey(key) });
      try {
        await api.post(subscriptionEndpoint, next.toJSON());
      } catch (err) {
        if (!existing) await next.unsubscribe();
        throw err;
      }
      setSubscription(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Notifikasi belum dapat diubah.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHead title="Notifikasi perangkat" />
      {!usable ? <p>Buka portal dari ikon aplikasi yang sudah dipasang di perangkat untuk mengaktifkan notifikasi.</p> :
        loading ? <SkeletonList rows={1} /> : (
          <>
            {key || subscription ? (
              <>
                <p>{subscription ? "Notifikasi aktif untuk perangkat ini." : "Aktifkan notifikasi untuk menerima pembaruan saat portal ditutup."}</p>
                <Button variant={subscription ? "secondary" : "primary"} onClick={() => void toggle()} disabled={busy}
                  style={{ minHeight: 44 }}>
                  {busy ? "Memproses…" : subscription ? "Nonaktifkan notifikasi" : "Aktifkan notifikasi"}
                </Button>
              </>
            ) : !error ? <p>Layanan notifikasi perangkat belum tersedia.</p> : null}
            {error ? <Notice tone="danger">{error}{!key && !subscription ? <Button onClick={() => setReload((n) => n + 1)}>Muat ulang</Button> : null}</Notice> : null}
          </>
        )}
    </Card>
  );
}
