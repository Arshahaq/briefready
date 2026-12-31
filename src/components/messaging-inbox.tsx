"use client";

import Link from "next/link";
import { ArrowLeft, ArrowUp, Check, CheckCheck, Clock3, LoaderCircle, MessageCircle, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { shouldPollMessages } from "@/lib/messaging";

type Conversation = {
  id: string;
  projectId: string;
  acceptedProposalId: string;
  projectTitle: string;
  category: string;
  otherName: string;
  lastMessageId: string | null;
  lastMessageSenderId: string | null;
  lastMessageBody: string | null;
  lastMessageAt: string | null;
  unreadCount: number;
};

type Message = {
  id: string;
  senderId: string;
  body: string;
  createdAt: string;
  deliveredAt: string | null;
  readAt: string | null;
  deliveryStatus: "sent" | "delivered" | "read" | null;
  localState?: "sending" | "failed";
};

type PendingMessage = { id: string; body: string };
const MESSAGE_POLL_MS = 2500;
const CONVERSATION_POLL_MS = 12_000;

function formatTime(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function mergeMessages(current: Message[], incoming: Message[]): Message[] {
  const byId = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, { ...byId.get(message.id), ...message });
  return [...byId.values()].sort((first, second) =>
    first.createdAt.localeCompare(second.createdAt) || first.id.localeCompare(second.id),
  );
}

export function MessagingInbox({ userId, userRole, selectedConversationId = null }: { userId: string; userRole: "client" | "freelancer"; selectedConversationId?: string | null }) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [pendingMessage, setPendingMessage] = useState<PendingMessage | null>(null);
  const [listError, setListError] = useState("");
  const [threadError, setThreadError] = useState("");
  const [sending, setSending] = useState(false);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(Boolean(selectedConversationId));
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const messagePane = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const selected = useMemo(
    () => conversations.find((conversation) => conversation.id === selectedConversationId) ?? null,
    [conversations, selectedConversationId],
  );

  const refreshConversations = useCallback(async () => {
    try {
      const response = await fetch("/api/conversations", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Your conversations could not be loaded.");
      setConversations(body.conversations);
      setListError("");
    } catch (reason) {
      setListError(reason instanceof Error ? reason.message : "Your conversations could not be loaded.");
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    const initialRefresh = window.setTimeout(() => void refreshConversations(), 0);
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshConversations();
    }, CONVERSATION_POLL_MS);
    const onFocus = () => {
      if (document.visibilityState === "visible") void refreshConversations();
    };
    document.addEventListener("visibilitychange", onFocus);
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearTimeout(initialRefresh);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener("focus", onFocus);
    };
  }, [refreshConversations]);

  useEffect(() => {
    if (!selectedConversationId) return;

    let active = true;
    let fetching = false;
    let initialLoad = true;

    async function pollMessages() {
      if (!shouldPollMessages({
        isInFlight: fetching,
        isHidden: document.visibilityState === "hidden",
        isInitialLoad: initialLoad,
      })) return;
      initialLoad = false;
      fetching = true;
      try {
        const response = await fetch(`/api/conversations/${encodeURIComponent(selectedConversationId!)}/messages`, { cache: "no-store" });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "This conversation could not be loaded.");
        if (!active) return;
        const received = body.messages as Message[];
        setMessages((current) => mergeMessages(current, received));
        setHasOlder(received.length >= 50);
        setThreadError("");
        const unread = received.filter((message) => message.senderId !== userId && !message.readAt);
        if (unread.length) {
          const status = document.visibilityState === "visible" && document.hasFocus() ? "read" : "delivered";
          const receiptResponse = await fetch(`/api/conversations/${encodeURIComponent(selectedConversationId!)}/receipts`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status, messageIds: unread.map((message) => message.id) }),
          });
          if (!receiptResponse.ok) throw new Error("Message receipt could not be updated.");
          const receiptTime = new Date().toISOString();
          setMessages((current) => current.map((message) =>
            unread.some((item) => item.id === message.id)
              ? { ...message, deliveredAt: message.deliveredAt ?? receiptTime, readAt: status === "read" ? message.readAt ?? receiptTime : message.readAt }
              : message,
          ));
          if (status === "read") void refreshConversations();
        }
      } catch (reason) {
        if (active) setThreadError(reason instanceof Error ? reason.message : "Messages could not be loaded.");
      } finally {
        if (active) setLoadingMessages(false);
        fetching = false;
      }
    }

    void pollMessages();
    const interval = window.setInterval(() => void pollMessages(), MESSAGE_POLL_MS);
    const onFocus = () => {
      if (document.visibilityState === "visible") void pollMessages();
    };
    document.addEventListener("visibilitychange", onFocus);
    window.addEventListener("focus", onFocus);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener("focus", onFocus);
    };
  }, [refreshConversations, selectedConversationId, userId]);

  useEffect(() => {
    if (stickToBottom.current && messagePane.current) messagePane.current.scrollTop = messagePane.current.scrollHeight;
  }, [messages]);

  async function loadOlder() {
    const first = messages[0];
    if (!selectedConversationId || !first || loadingOlder) return;
    setLoadingOlder(true);
    stickToBottom.current = false;
    try {
      const response = await fetch(`/api/conversations/${encodeURIComponent(selectedConversationId)}/messages?before=${encodeURIComponent(first.id)}`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Earlier messages could not be loaded.");
      const older = body.messages as Message[];
      setMessages((current) => mergeMessages(current, older));
      setHasOlder(older.length >= 50);
    } catch (reason) {
      setThreadError(reason instanceof Error ? reason.message : "Earlier messages could not be loaded.");
    } finally {
      setLoadingOlder(false);
    }
  }

  async function sendMessage(message: PendingMessage) {
    if (!selectedConversationId || sending) return;
    setSending(true);
    setThreadError("");
    const optimistic: Message = {
      id: message.id,
      senderId: userId,
      body: message.body,
      createdAt: new Date().toISOString(),
      deliveredAt: null,
      readAt: null,
      deliveryStatus: "sent",
      localState: "sending",
    };
    setMessages((current) => mergeMessages(current, [optimistic]));
    stickToBottom.current = true;
    setPendingMessage(message);
    try {
      const response = await fetch(`/api/conversations/${encodeURIComponent(selectedConversationId)}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(message),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Your message could not be sent.");
      setMessages((current) => mergeMessages(current, [{ ...body.message, senderId: userId, deliveredAt: null, readAt: null, deliveryStatus: "sent" }]));
      setMessages((current) => current.map((item) => item.id === message.id ? { ...item, localState: undefined } : item));
      setDraft("");
      setPendingMessage(null);
      void refreshConversations();
    } catch (reason) {
      setMessages((current) => current.map((item) => item.id === message.id ? { ...item, localState: "failed" } : item));
      setThreadError(reason instanceof Error ? reason.message : "Your message could not be sent.");
    } finally {
      setSending(false);
    }
  }

  function submitMessage(event: React.FormEvent) {
    event.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;
    void sendMessage({ id: crypto.randomUUID(), body });
  }

  const unreadTotal = conversations.reduce((total, conversation) => total + conversation.unreadCount, 0);

  return (
    <div className="wrap py-7 sm:py-10">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-blue text-sm font-semibold">Private project conversations</p>
          <h1 className="mt-1 text-3xl font-bold sm:text-4xl">Messages</h1>
          <p className="text-soft mt-2 text-sm">Keep project conversations with the client and accepted freelancer in one place.</p>
        </div>
        {unreadTotal > 0 && <span className="rounded-full bg-blue/10 px-3 py-1 text-sm font-semibold text-blue">{unreadTotal} unread</span>}
      </div>
      <div className="grid min-h-[min(72vh,720px)] overflow-hidden rounded-xl border border-line bg-surface shadow-sm lg:grid-cols-[20rem_minmax(0,1fr)]">
        <aside className={`border-line flex min-h-0 flex-col border-r ${selectedConversationId ? "hidden lg:flex" : "flex"}`} aria-label="Conversation list">
          <div className="border-line border-b px-5 py-4">
            <h2 className="font-bold">Your conversations</h2>
            <p className="text-soft mt-1 text-xs">{conversations.length} project{conversations.length === 1 ? "" : "s"}</p>
          </div>
          {loadingList && <p className="text-soft p-5 text-sm" role="status">Loading conversations…</p>}
          {listError && <p className="text-red bg-red-wash m-4 rounded-md p-3 text-sm" role="alert">{listError}</p>}
          {!loadingList && !listError && conversations.length === 0 && (
            <div className="p-5">
              <MessageCircle className="text-soft" size={24} aria-hidden />
              <p className="mt-3 font-semibold">No conversations yet</p>
              <p className="text-soft mt-1 text-sm">A private chat opens when a client accepts a proposal.</p>
            </div>
          )}
          <ul className="min-h-0 divide-y divide-line overflow-y-auto">
            {conversations.map((conversation) => (
              <li key={conversation.id}>
                <Link
                  href={`/messages/${conversation.id}`}
                  aria-current={selectedConversationId === conversation.id ? "page" : undefined}
                  className={`block border-l-2 px-5 py-4 transition-colors hover:bg-blue/5 ${selectedConversationId === conversation.id ? "border-blue bg-blue/5" : "border-transparent"}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{conversation.otherName}</p>
                      <p className="text-blue mt-0.5 truncate text-xs font-semibold">{conversation.projectTitle}</p>
                    </div>
                    <time className="text-soft shrink-0 text-[11px]" dateTime={conversation.lastMessageAt ?? undefined}>{formatTime(conversation.lastMessageAt)}</time>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-3">
                    <p className="text-soft truncate text-sm">{conversation.lastMessageBody ?? "Conversation started"}</p>
                    {conversation.unreadCount > 0 && <span className="bg-blue inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-bold text-white">{conversation.unreadCount > 99 ? "99+" : conversation.unreadCount}</span>}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </aside>

        <section className={`flex min-h-[min(72vh,720px)] min-w-0 flex-col ${selectedConversationId ? "flex" : "hidden lg:flex"}`} aria-label="Message thread">
          {selectedConversationId ? (
            <>
              <header className="border-line flex items-center gap-3 border-b px-4 py-3 sm:px-6">
                <Link href="/messages" className="btn btn-quiet px-2 lg:hidden" aria-label="Back to conversations"><ArrowLeft size={18} aria-hidden /></Link>
                <div className="min-w-0">
                  <p className="text-soft truncate text-xs font-semibold">{selected?.category ?? "Project"}</p>
                  <h2 className="truncate font-bold">{selected?.otherName ?? "Project conversation"}</h2>
                </div>
                {selected && <Link className="text-blue ml-auto truncate text-sm font-semibold underline" href={userRole === "client" ? `/client/projects/${selected.projectId}` : `/projects/${selected.projectId}`}>View project</Link>}
              </header>
              {threadError && <p className="text-red bg-red-wash m-4 rounded-md p-3 text-sm" role="alert">{threadError}</p>}
              <div
                ref={messagePane}
                className="flex-1 space-y-4 overflow-y-auto bg-paper/50 px-4 py-5 sm:px-6"
                onScroll={(event) => {
                  const element = event.currentTarget;
                  stickToBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 100;
                }}
                role="log"
                aria-live="polite"
                aria-relevant="additions text"
                aria-label="Messages"
              >
                {loadingMessages && messages.length === 0 && <p className="text-soft py-6 text-center text-sm" role="status"><LoaderCircle className="mr-2 inline animate-spin" size={16} aria-hidden />Loading messages…</p>}
                {hasOlder && (
                  <div className="text-center">
                    <button className="btn btn-quiet text-sm" type="button" onClick={() => void loadOlder()} disabled={loadingOlder}>
                      {loadingOlder ? "Loading…" : "Load earlier messages"}
                    </button>
                  </div>
                )}
                {!loadingMessages && messages.length === 0 && !threadError && <p className="text-soft py-10 text-center text-sm">This is the start of your project conversation.</p>}
                {messages.map((message) => {
                  const mine = message.senderId === userId;
                  const status = message.localState === "sending" ? "Sending…" : message.localState === "failed" ? "Not sent" : message.deliveryStatus;
                  return (
                    <article key={message.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                      <div className={`max-w-[min(88%,38rem)] rounded-2xl px-4 py-3 shadow-sm ${mine ? "rounded-br-sm bg-ink text-white" : "rounded-bl-sm border border-line bg-white"}`}>
                        <p className="wrap-break-word text-sm whitespace-pre-wrap">{message.body}</p>
                        <div className={`mt-2 flex items-center justify-end gap-1.5 text-[11px] ${mine ? "text-white/70" : "text-soft"}`}>
                          <time dateTime={message.createdAt}>{formatTime(message.createdAt)}</time>
                          {mine && (
                            <>
                              {status === "read" ? <CheckCheck size={14} aria-hidden /> : status === "delivered" ? <CheckCheck size={14} aria-hidden /> : status === "sent" ? <Check size={14} aria-hidden /> : <Clock3 size={13} aria-hidden />}
                              <span>{status === "read" ? "Read" : status === "delivered" ? "Delivered" : status === "sent" ? "Sent" : status}</span>
                              {message.localState === "failed" && pendingMessage?.id === message.id && (
                                <button className="ml-1 underline" type="button" onClick={() => void sendMessage(pendingMessage)}>Retry</button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
              <form className="border-line border-t bg-surface p-3 sm:p-4" onSubmit={submitMessage}>
                <label className="sr-only" htmlFor="message-composer">Write a message</label>
                <div className="flex items-end gap-2">
                  <textarea
                    id="message-composer"
                    className="field min-h-12 flex-1 resize-y"
                    rows={2}
                    maxLength={4000}
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.shiftKey) {
                        event.preventDefault();
                        event.currentTarget.form?.requestSubmit();
                      }
                    }}
                    placeholder="Write a project message…"
                    disabled={sending}
                  />
                  <button className="btn btn-primary min-h-12 px-4" type="submit" disabled={sending || !draft.trim()} aria-label="Send message">
                    {sending ? <LoaderCircle className="animate-spin" size={18} aria-hidden /> : <ArrowUp size={19} aria-hidden />}
                    <span className="sr-only">Send</span>
                  </button>
                </div>
                <div className="text-soft mt-2 flex items-center justify-between gap-3 text-xs">
                  <span>Enter to send · Shift+Enter for a new line</span>
                  <span>{draft.length}/4000</span>
                </div>
              </form>
            </>
          ) : (
            <div className="m-auto max-w-sm px-6 text-center">
              <div className="bg-blue/5 text-blue mx-auto flex size-14 items-center justify-center rounded-full"><MessageCircle size={25} aria-hidden /></div>
              <h2 className="mt-4 text-xl font-bold">Your project conversations</h2>
              <p className="text-soft mt-2 text-sm">Choose a conversation to continue, or check back after a proposal is accepted.</p>
              <button className="btn btn-quiet mt-4" type="button" onClick={() => void refreshConversations()}><RefreshCw size={15} aria-hidden /> Refresh</button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
