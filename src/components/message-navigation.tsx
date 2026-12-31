"use client";

import Link from "next/link";
import { MessageCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type ConversationSummary = {
  id: string;
  otherName: string;
  projectTitle: string;
  lastMessageId: string | null;
  lastMessageSenderId: string | null;
  unreadCount: number;
};

const POLL_MS = 15_000;

export function MessageNavigation({ userId }: { userId: string }) {
  const [unread, setUnread] = useState(0);
  const [notice, setNotice] = useState("");
  const [refreshError, setRefreshError] = useState("");
  const previous = useRef<Map<string, string | null> | null>(null);
  const noticeTimer = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    let fetching = false;

    async function refresh() {
      if (fetching || document.visibilityState === "hidden") return;
      fetching = true;
      try {
        const response = await fetch("/api/conversations", { cache: "no-store" });
        if (!active) return;
        if (!response.ok) {
          setRefreshError("Message updates are temporarily unavailable.");
          return;
        }
        const body = await response.json() as { conversations: ConversationSummary[] };
        if (!active) return;
        if (!Array.isArray(body.conversations)) {
          setRefreshError("Message updates are temporarily unavailable.");
          return;
        }
        setRefreshError("");
        const conversations = body.conversations;
        setUnread(conversations.reduce((total, item) => total + item.unreadCount, 0));
        if (previous.current) {
          const incoming = conversations.find((item) =>
            item.lastMessageId &&
            item.lastMessageSenderId !== userId &&
            previous.current?.get(item.id) !== item.lastMessageId,
          );
          const isOpenThread = /^\/messages\/[0-9a-f-]+$/i.test(window.location.pathname);
          if (incoming && !isOpenThread) {
            setNotice(`New message from ${incoming.otherName} · ${incoming.projectTitle}`);
            if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
            noticeTimer.current = window.setTimeout(() => setNotice(""), 6000);
          }
        }
        previous.current = new Map(conversations.map((item) => [item.id, item.lastMessageId]));
      } catch {
        if (active) setRefreshError("Message updates are temporarily unavailable.");
      } finally {
        fetching = false;
      }
    }

    const onVisibility = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    void refresh();
    const interval = window.setInterval(() => void refresh(), POLL_MS);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onVisibility);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onVisibility);
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    };
  }, [userId]);

  return (
    <>
      <Link
        className="btn btn-quiet relative"
        href="/messages"
        aria-label={`Messages${unread ? `, ${unread} unread` : ""}`}
      >
        <MessageCircle size={17} aria-hidden />
        <span>Messages</span>
        {unread > 0 && <span className="bg-blue ml-1 inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-bold text-white">{unread > 99 ? "99+" : unread}</span>}
      </Link>
      {notice && (
        <div className="fixed top-20 right-4 z-50 max-w-sm rounded-lg border border-line bg-surface p-4 shadow-lg" role="status" aria-live="polite">
          <div className="flex items-start gap-3">
            <MessageCircle className="text-blue mt-0.5 shrink-0" size={18} aria-hidden />
            <p className="text-sm font-semibold">{notice}</p>
            <button type="button" className="text-soft ml-auto min-h-8 px-2" onClick={() => setNotice("")} aria-label="Dismiss message notification">×</button>
          </div>
          <Link className="text-blue mt-2 inline-block text-sm font-semibold underline" href="/messages">Open messages</Link>
        </div>
      )}
      {refreshError && <span className="text-red text-xs" role="status">{refreshError}</span>}
    </>
  );
}
