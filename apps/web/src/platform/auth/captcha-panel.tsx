"use client";

import {
  ArrowRightOutlined,
  CheckCircleFilled,
  CheckOutlined,
  CloseOutlined,
  LoadingOutlined,
  PauseOutlined,
  PictureOutlined,
  ReloadOutlined,
  RightOutlined,
  SafetyCertificateOutlined,
  SoundFilled,
  SoundOutlined,
} from "@ant-design/icons";
import { Button, Input, Modal, Skeleton, Tooltip } from "antd";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { ApiError, mutate } from "@/platform/api/client";
import { FeedbackBubble } from "@/platform/components/feedback-bubble";
import { useSubmitAction } from "@/platform/forms/use-submit-action";
import { usePreferences } from "@/platform/providers";
import type { MessageKey } from "@/platform/i18n/messages";
import type { CaptchaAction, LocalCaptchaChallenge } from "./api-types";
import { createCaptchaPanelAutoLoader } from "./captcha-panel-runtime.mjs";
import {
  appendSliderSample,
  buildSliderTrail,
  createCaptchaAttemptGuard,
  isLocalCaptchaChallenge,
  normalizeCaptchaAnswer,
} from "./captcha-runtime.mjs";

export type { CaptchaAction } from "./api-types";

export type CaptchaProof = {
  captchaProofId: string;
  action: CaptchaAction;
  attemptId: string | null;
  expiresAt: string;
};

export type CaptchaPanelHandle = {
  verifyForSubmit: () => Promise<CaptchaProof | null>;
  refresh: () => void;
};

type CaptchaPanelProps = {
  action: CaptchaAction;
  attemptId?: string;
  mode?: "panel" | "password-login";
  challengeType?: string | null;
  disabled?: boolean;
  onVerified: (proof: CaptchaProof) => void;
  onCancel: () => void;
  onSubmitReady?: (ready: boolean) => void;
};

type SliderSample = { x: number; y: number; elapsedMs: number };
type SliderStatus = "idle" | "verifying" | "success" | "error";

export const CaptchaPanel = forwardRef<CaptchaPanelHandle, CaptchaPanelProps>(function CaptchaPanel({
  action: captchaAction,
  attemptId,
  mode = "panel",
  challengeType,
  disabled = false,
  onVerified,
  onCancel,
  onSubmitReady,
}, ref) {
  const { locale, t } = usePreferences();
  const generation = useRef(createCaptchaAttemptGuard());
  const autoLoader = useRef(createCaptchaPanelAutoLoader());
  const sliderStartedAt = useRef(0);
  const sliderSamples = useRef<SliderSample[]>([]);
  const sliderXRef = useRef(0);
  const sliderTrackRef = useRef<HTMLDivElement | null>(null);
  const sliderDragRef = useRef<{ pointerId: number; startClientX: number; startSliderX: number } | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const autoPlayAudioRef = useRef(false);
  const preVerifiedRef = useRef<{ proof: CaptchaProof; validUntilMs: number } | null>(null);
  const modalSubmitResolverRef = useRef<((proof: CaptchaProof | null) => void) | null>(null);

  const [audioPlaying, setAudioPlaying] = useState(false);
  const [challenge, setChallenge] = useState<LocalCaptchaChallenge | null>(null);
  const [answer, setAnswer] = useState("");
  const answerRef = useRef("");
  const [sliderX, setSliderX] = useState(0);
  const [sliderDragging, setSliderDragging] = useState(false);
  const [sliderStatus, setSliderStatus] = useState<SliderStatus>("idle");
  const [loadAttempted, setLoadAttempted] = useState(false);
  const [modalOpen, setModalOpen] = useState(() => mode === "panel");
  const [awaitingSubmitModal, setAwaitingSubmitModal] = useState(false);
  const [preVerified, setPreVerified] = useState(false);

  const isSliderLoginFlow = mode === "password-login"
    && (challengeType === "SLIDER" || challenge?.type === "SLIDER");

  const actionState = useSubmitAction({
    errorKeys: [
      "captchaUnavailable", "captchaInvalid", "captchaChallengeExpired", "captchaChallengeLocked",
      "captchaRateLimited", "captchaPolicyChanged", "captchaAccessibleAlternativeUnavailable",
      "forbidden", "unavailable",
    ],
    fallback: "captchaUnavailable",
    mapError: cause => {
      if (cause instanceof ApiError && cause.status === 403) return "forbidden";
      if (cause instanceof ApiError && cause.status === 429) return "captchaRateLimited";
      if (cause instanceof ApiError && [
        "captchaInvalid", "captchaChallengeExpired", "captchaChallengeLocked",
        "captchaPolicyChanged", "captchaAccessibleAlternativeUnavailable",
      ].includes(cause.message)) return cause.message as MessageKey;
      return "captchaUnavailable";
    },
  });

  function clearFeedbackTimer() {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
  }

  function stopAudio() {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
    setAudioPlaying(false);
  }

  function settlePendingModalSubmit(proof: CaptchaProof | null) {
    const resolver = modalSubmitResolverRef.current;
    if (resolver) {
      modalSubmitResolverRef.current = null;
      setAwaitingSubmitModal(false);
      resolver(proof);
    }
  }

  function clearPreVerified() {
    preVerifiedRef.current = null;
    setPreVerified(false);
  }

  useEffect(() => () => {
    generation.current.invalidate();
    clearFeedbackTimer();
    stopAudio();
    settlePendingModalSubmit(null);
  }, []);

  useEffect(() => {
    if (!preVerified || !preVerifiedRef.current) return;
    const remainingMs = preVerifiedRef.current.validUntilMs - Date.now();
    if (remainingMs <= 0) {
      clearPreVerified();
      return;
    }
    const timer = window.setTimeout(() => {
      clearPreVerified();
    }, remainingMs);
    return () => window.clearTimeout(timer);
  }, [preVerified]);

  useEffect(() => {
    generation.current.invalidate();
    clearFeedbackTimer();
    stopAudio();
    autoPlayAudioRef.current = false;
    clearPreVerified();
    settlePendingModalSubmit(null);
    setChallenge(null);
    answerRef.current = "";
    setAnswer("");
    sliderXRef.current = 0;
    setSliderX(0);
    setSliderDragging(false);
    setSliderStatus("idle");
    setLoadAttempted(false);
    sliderSamples.current = [];
    sliderStartedAt.current = 0;

    if (mode === "panel") {
      setModalOpen(true);
      return autoLoader.current.schedule({ action: captchaAction, attemptId, locale }, () => {
        void start(false);
      });
    }

    if (challengeType === "SLIDER") {
      setModalOpen(false);
      onSubmitReady?.(true);
      return () => {
        autoLoader.current.cancel();
      };
    }

    onSubmitReady?.(false);
    return autoLoader.current.schedule({ action: captchaAction, attemptId, locale }, () => {
      void start(false);
    });
  }, [captchaAction, attemptId, challengeType, locale, mode, onSubmitReady]);

  useEffect(() => {
    if (challenge?.type !== "AUDIO" || !autoPlayAudioRef.current) return;
    autoPlayAudioRef.current = false;
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = 0;
    void audio.play().catch(() => {
      setAudioPlaying(false);
    });
  }, [challenge?.challengeId, challenge?.type]);

  async function start(accessible: boolean) {
    if (actionState.isPending()) {
      autoLoader.current.defer(() => { void start(accessible); });
      return;
    }
    const currentGeneration = generation.current.begin();
    clearFeedbackTimer();
    stopAudio();
    setLoadAttempted(true);
    setChallenge(null);
    answerRef.current = "";
    setAnswer("");
    sliderXRef.current = 0;
    setSliderX(0);
    setSliderDragging(false);
    setSliderStatus("idle");
    sliderSamples.current = [];
    sliderStartedAt.current = 0;
    actionState.setError(null);
    const isCurrent = () => generation.current.isCurrent(currentGeneration);
    try {
      await actionState.run(async () => {
        let next: LocalCaptchaChallenge;
        try {
          next = await mutate<LocalCaptchaChallenge>("/auth/captcha/challenges", "POST", {
            action: captchaAction,
            ...(attemptId ? { attemptId } : {}),
            accessible,
            locale,
          });
        } catch (cause) {
          if (!isCurrent()) return false;
          throw cause;
        }
        if (!isCurrent()) return false;
        if (!isLocalCaptchaChallenge(next, captchaAction, attemptId)) throw new Error("captchaUnavailable");
        setChallenge(next);
        sliderStartedAt.current = Date.now();
        if (next.type === "SLIDER") {
          sliderSamples.current = [{ x: 0, y: next.pieceY!, elapsedMs: 0 }];
        }
        return false;
      });
    } finally {
      autoLoader.current.flush();
    }
  }

  async function verifyRaw(overrideSliderX?: number): Promise<{ proof: CaptchaProof; challengeExpiresAt: string } | null> {
    if (!challenge || actionState.isPending()) return null;
    stopAudio();
    actionState.setError(null);
    const activeChallenge = challenge;
    const currentGeneration = generation.current.begin();
    const isCurrent = () => generation.current.isCurrent(currentGeneration);
    let verified: { proof: CaptchaProof; challengeExpiresAt: string } | null = null;
    try {
      await actionState.run(async () => {
        let payload: Record<string, unknown>;
        if (activeChallenge.type === "SLIDER") {
          const submittedX = overrideSliderX ?? sliderXRef.current;
          const durationMs = Math.max(16, Date.now() - sliderStartedAt.current);
          payload = {
            challengeId: activeChallenge.challengeId,
            sliderX: submittedX,
            durationMs,
            trail: buildSliderTrail(submittedX, activeChallenge.pieceY!, durationMs, sliderSamples.current),
          };
        } else {
          const latestAnswer = answerRef.current;
          if (latestAnswer.length !== 6) throw new Error("captchaInvalid");
          payload = { challengeId: activeChallenge.challengeId, answer: latestAnswer };
        }
        let proof: CaptchaProof;
        try {
          proof = await mutate<CaptchaProof>("/auth/captcha/verify", "POST", payload);
        } catch (cause) {
          if (!isCurrent()) return false;
          throw cause;
        }
        if (!isCurrent()) return false;
        if (proof.action !== captchaAction
          || proof.attemptId !== (attemptId ?? null)
          || typeof proof.captchaProofId !== "string"
          || !proof.captchaProofId
          || !Number.isFinite(Date.parse(proof.expiresAt))
          || Date.parse(proof.expiresAt) <= Date.now()) {
          throw new Error("captchaUnavailable");
        }
        verified = { proof, challengeExpiresAt: activeChallenge.expiresAt };
        return true;
      });
    } finally {
      autoLoader.current.flush();
    }
    return verified;
  }

  function deliverModalProof(proof: CaptchaProof, challengeExpiresAt: string) {
    setModalOpen(false);
    setChallenge(null);
    setSliderStatus("idle");
    sliderXRef.current = 0;
    setSliderX(0);
    answerRef.current = "";
    setAnswer("");
    if (modalSubmitResolverRef.current) {
      const resolver = modalSubmitResolverRef.current;
      modalSubmitResolverRef.current = null;
      setAwaitingSubmitModal(false);
      onVerified(proof);
      resolver(proof);
      return;
    }
    if (mode === "password-login") {
      const validUntilMs = Math.min(Date.parse(proof.expiresAt), Date.parse(challengeExpiresAt)) - 3_000;
      if (Number.isFinite(validUntilMs) && validUntilMs > Date.now()) {
        preVerifiedRef.current = { proof, validUntilMs };
        setPreVerified(true);
      }
      return;
    }
    onVerified(proof);
  }

  async function submitModalSliderAttempt(finalSliderX: number) {
    if (!challenge || challenge.type !== "SLIDER" || actionState.isPending()) return;
    setSliderStatus("verifying");
    const verified = await verifyRaw(finalSliderX);
    if (verified) {
      setSliderStatus("success");
      clearFeedbackTimer();
      feedbackTimerRef.current = window.setTimeout(() => {
        feedbackTimerRef.current = null;
        deliverModalProof(verified.proof, verified.challengeExpiresAt);
      }, 220);
      return;
    }
    setSliderStatus("error");
    clearFeedbackTimer();
    feedbackTimerRef.current = window.setTimeout(() => {
      feedbackTimerRef.current = null;
      setSliderStatus("idle");
      sliderXRef.current = 0;
      setSliderX(0);
      void start(false);
    }, 420);
  }

  async function submitModalCodeAttempt() {
    if (!challenge || challenge.type === "SLIDER" || actionState.isPending() || answerRef.current.length !== 6) return;
    const verified = await verifyRaw();
    if (verified) {
      deliverModalProof(verified.proof, verified.challengeExpiresAt);
    }
  }

  function openSliderModal() {
    clearPreVerified();
    actionState.setError(null);
    setModalOpen(true);
    void start(false);
  }

  async function verifyForSubmit(): Promise<CaptchaProof | null> {
    if (isSliderLoginFlow) {
      const cached = preVerifiedRef.current;
      if (cached && Date.now() < cached.validUntilMs) {
        clearPreVerified();
        onVerified(cached.proof);
        return cached.proof;
      }
      clearPreVerified();
      return new Promise<CaptchaProof | null>(resolve => {
        settlePendingModalSubmit(null);
        modalSubmitResolverRef.current = resolve;
        setAwaitingSubmitModal(true);
        setModalOpen(true);
        void start(false);
      });
    }
    if (!canInlineVerify) return null;
    const verified = await verifyRaw();
    if (!verified) return null;
    onVerified(verified.proof);
    return verified.proof;
  }

  function refresh() {
    clearPreVerified();
    if (isSliderLoginFlow) {
      if (modalOpen) {
        autoPlayAudioRef.current = challenge?.type === "AUDIO";
        void start(challenge?.type === "AUDIO");
      } else {
        setChallenge(null);
      }
      return;
    }
    if (challenge) {
      autoPlayAudioRef.current = challenge.type === "AUDIO";
      void start(challenge.type === "AUDIO");
    }
  }

  function closeModal() {
    if (sliderStatus === "verifying" || sliderStatus === "success") return;
    autoLoader.current.cancel();
    generation.current.invalidate();
    clearFeedbackTimer();
    stopAudio();
    setModalOpen(false);
    setChallenge(null);
    answerRef.current = "";
    setAnswer("");
    sliderXRef.current = 0;
    setSliderX(0);
    setSliderDragging(false);
    setSliderStatus("idle");
    actionState.setError(null);
    if (modalSubmitResolverRef.current) {
      settlePendingModalSubmit(null);
      return;
    }
    if (mode === "panel") {
      onCancel();
    }
  }

  function toggleAudioPlayback() {
    const audio = audioRef.current;
    if (!audio) return;
    if (!audio.paused && !audio.ended) {
      audio.pause();
      return;
    }
    audio.currentTime = 0;
    void audio.play().catch(() => {
      setAudioPlaying(false);
    });
  }

  function updateAnswer(value: string, autoSubmitInModal: boolean) {
    const latestAnswer = normalizeCaptchaAnswer(value);
    answerRef.current = latestAnswer;
    setAnswer(latestAnswer);
    if (autoSubmitInModal && latestAnswer.length === 6 && !actionState.isPending()) {
      void submitModalCodeAttempt();
    }
  }

  function updateSlider(value: number) {
    if (!challenge || challenge.type !== "SLIDER") return;
    const maxSliderX = Math.max(1, challenge.width! - challenge.pieceWidth!);
    const nextX = Math.max(0, Math.min(maxSliderX, Math.round(value)));
    const elapsedMs = Math.max(0, Date.now() - sliderStartedAt.current);
    sliderSamples.current = appendSliderSample(
      sliderSamples.current,
      { x: nextX, y: challenge.pieceY!, elapsedMs },
    );
    sliderXRef.current = nextX;
    setSliderX(nextX);
  }

  function onSliderPointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    if (!challenge || challenge.type !== "SLIDER" || modalControlsDisabled || actionState.pending || sliderStatus !== "idle") {
      return;
    }
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointer events without active hardware pointer capture still track move/up.
    }
    if (sliderXRef.current === 0) {
      sliderStartedAt.current = Date.now();
      sliderSamples.current = [{ x: 0, y: challenge.pieceY!, elapsedMs: 0 }];
    }
    sliderDragRef.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startSliderX: sliderXRef.current,
    };
    setSliderDragging(true);
  }

  function onSliderPointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = sliderDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !challenge || challenge.type !== "SLIDER") return;
    const trackWidth = sliderTrackRef.current?.getBoundingClientRect().width || challenge.width || 320;
    const deltaLogical = ((event.clientX - drag.startClientX) / trackWidth) * (challenge.width || 320);
    updateSlider(drag.startSliderX + deltaLogical);
  }

  function onSliderPointerEnd(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = sliderDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    sliderDragRef.current = null;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Pointer capture may already be released by the browser on cancel/blur.
    }
    setSliderDragging(false);
    const finalX = sliderXRef.current;
    if (finalX > 4) {
      void submitModalSliderAttempt(finalX);
    } else {
      sliderXRef.current = 0;
      setSliderX(0);
    }
  }

  function onSliderKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (!challenge || challenge.type !== "SLIDER" || modalControlsDisabled || actionState.pending || sliderStatus !== "idle") {
      return;
    }
    const step = event.shiftKey ? 16 : 6;
    if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      if (sliderXRef.current === 0) {
        sliderStartedAt.current = Date.now();
        sliderSamples.current = [{ x: 0, y: challenge.pieceY!, elapsedMs: 0 }];
      }
      updateSlider(sliderXRef.current + step);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      updateSlider(sliderXRef.current - step);
    } else if ((event.key === "Enter" || event.key === " ") && sliderXRef.current > 0) {
      event.preventDefault();
      void submitModalSliderAttempt(sliderXRef.current);
    }
  }

  const audioLanguage = resolveAudioLanguage(locale);
  const audioPlayTooltip = `${t("captchaAudioVerification")}（${t("captchaAudioLanguageHint", { language: t(audioLanguage.languageKey) })}）`;
  const modalControlsDisabled = disabled && !awaitingSubmitModal;
  const canInlineVerify = Boolean(challenge)
    && challenge?.type !== "SLIDER"
    && answer.length === 6
    && !actionState.pending
    && !disabled;
  const submitReady = isSliderLoginFlow ? (!disabled || preVerified) : canInlineVerify;

  useImperativeHandle(ref, () => ({ verifyForSubmit, refresh }), [verifyForSubmit, refresh]);

  useEffect(() => {
    if (mode === "password-login") onSubmitReady?.(submitReady);
  }, [mode, onSubmitReady, submitReady]);

  const hasAccessibleAlternative = challenge?.accessibleAlternativeAvailable === true;
  const usePopupModal = mode === "panel" || isSliderLoginFlow;
  const modalLoading = modalOpen && !challenge && (actionState.pending || !loadAttempted);

  const renderVerificationModal = () => (
    <Modal
      open={modalOpen}
      centered
      width={384}
      footer={null}
      closable={false}
      maskClosable={sliderStatus !== "verifying" && sliderStatus !== "success"}
      destroyOnHidden
      className="captcha-verify-modal"
      onCancel={closeModal}
    >
      <div className="captcha-modal-content" aria-label={t("captchaHumanVerification")}>
        <div className="captcha-modal-header">
          <span className="captcha-modal-title">{t("captchaHumanVerification")}</span>
          <div className="captcha-modal-toolbar">
            <Tooltip title={t("captchaRefresh")}>
              <Button
                type="text"
                className="captcha-modal-tool-btn"
                aria-label={t("captchaRefresh")}
                icon={<ReloadOutlined />}
                loading={actionState.pending && Boolean(challenge)}
                disabled={modalControlsDisabled || sliderStatus === "verifying" || sliderStatus === "success"}
                onClick={() => {
                  const keepAudio = challenge?.type === "AUDIO";
                  autoPlayAudioRef.current = keepAudio;
                  void start(keepAudio);
                }}
              />
            </Tooltip>
            {(hasAccessibleAlternative || challenge?.type === "AUDIO") && (
              <Tooltip title={t(challenge?.type === "AUDIO" ? "captchaVisualVerification" : "captchaAudioVerification")}>
                <Button
                  type="text"
                  className="captcha-modal-tool-btn"
                  aria-label={t(challenge?.type === "AUDIO" ? "captchaVisualVerification" : "captchaAudioVerification")}
                  icon={challenge?.type === "AUDIO" ? <PictureOutlined /> : <SoundOutlined />}
                  disabled={modalControlsDisabled || actionState.pending || sliderStatus === "verifying" || sliderStatus === "success"}
                  onClick={() => {
                    const nextAudio = challenge?.type !== "AUDIO";
                    autoPlayAudioRef.current = nextAudio;
                    void start(nextAudio);
                  }}
                />
              </Tooltip>
            )}
            <Tooltip title={t("close")}>
              <Button
                type="text"
                className="captcha-modal-tool-btn"
                aria-label={t("close")}
                icon={<CloseOutlined />}
                disabled={sliderStatus === "verifying" || sliderStatus === "success"}
                onClick={closeModal}
              />
            </Tooltip>
          </div>
        </div>

        <FeedbackBubble id="captcha-modal-error" content={actionState.error && sliderStatus !== "error" ? t(actionState.error as MessageKey) : undefined} />

        {modalLoading && (
          <div className="captcha-modal-skeleton" role="status" aria-label={t("loading")}>
            <div className="captcha-modal-skeleton-stage" />
            <Skeleton.Input active block />
          </div>
        )}

        {!modalLoading && !challenge && (
          <div className="captcha-answer">
            <Button
              block
              icon={<ReloadOutlined />}
              disabled={modalControlsDisabled || actionState.pending}
              onClick={() => void start(false)}
            >
              {t("retry")}
            </Button>
          </div>
        )}

        {challenge?.type === "SLIDER" && (() => {
          const width = challenge.width || 320;
          const height = challenge.height || 160;
          const pieceWidth = challenge.pieceWidth || 52;
          const pieceHeight = challenge.pieceHeight || 52;
          const maxSliderX = Math.max(1, width - pieceWidth);
          const pieceLeftPct = (sliderX / width) * 100;
          const pieceWidthPct = (pieceWidth / width) * 100;
          return (
            <div className="captcha-slider-challenge">
              <div
                className="captcha-slider-frame"
                style={{ aspectRatio: `${width} / ${height}` }}
              >
                <img
                  className="captcha-slider-background"
                  src={challenge.backgroundDataUrl}
                  alt={t("captchaVisualChallengeAlt")}
                  draggable={false}
                />
                <img
                  className="captcha-slider-piece"
                  src={challenge.pieceDataUrl}
                  alt=""
                  draggable={false}
                  style={{
                    left: `${pieceLeftPct}%`,
                    top: `${((challenge.pieceY ?? 0) / height) * 100}%`,
                    width: `${pieceWidthPct}%`,
                    height: `${(pieceHeight / height) * 100}%`,
                  }}
                />
              </div>
              <div
                ref={sliderTrackRef}
                className={`captcha-slider-track${sliderDragging ? " is-dragging" : ""}${sliderStatus === "success" ? " is-success" : ""}${sliderStatus === "error" ? " is-error" : ""}`}
              >
                <div
                  className="captcha-slider-track-fill"
                  style={{ width: sliderX > 0 ? `calc(${pieceLeftPct}% + ${pieceWidthPct / 2}%)` : "0%" }}
                />
                <span
                  className="captcha-slider-track-hint"
                  style={{ opacity: sliderX > 6 || sliderStatus !== "idle" ? 0 : 1 }}
                >
                  {t("captchaSlideTrackHint")}
                </span>
                <button
                  type="button"
                  role="slider"
                  tabIndex={0}
                  className="captcha-slider-handle"
                  aria-label={t("captchaSliderLabel")}
                  aria-valuemin={0}
                  aria-valuemax={maxSliderX}
                  aria-valuenow={sliderX}
                  aria-valuetext={t("captchaSliderPosition", { value: sliderX })}
                  disabled={modalControlsDisabled || sliderStatus === "verifying" || sliderStatus === "success"}
                  style={{
                    left: `${pieceLeftPct}%`,
                    width: `${pieceWidthPct}%`,
                  }}
                  onPointerDown={onSliderPointerDown}
                  onPointerMove={onSliderPointerMove}
                  onPointerUp={onSliderPointerEnd}
                  onPointerCancel={onSliderPointerEnd}
                  onKeyDown={onSliderKeyDown}
                >
                  {sliderStatus === "success"
                    ? <CheckOutlined />
                    : sliderStatus === "error"
                      ? <CloseOutlined />
                      : sliderStatus === "verifying"
                        ? <LoadingOutlined />
                        : <ArrowRightOutlined />}
                </button>
              </div>
            </div>
          );
        })()}

        {challenge?.type === "IMAGE_TEXT" && (
          <div className="captcha-answer">
            <Input
              className="captcha-answer-input"
              aria-label={t("captchaDigitAnswer")}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={6}
              placeholder={t("captchaAnswerPlaceholder")}
              value={answer}
              disabled={modalControlsDisabled || actionState.pending}
              onChange={event => updateAnswer(event.target.value, true)}
              onPressEnter={() => { void submitModalCodeAttempt(); }}
            />
            <Tooltip title={t("captchaRefresh")}>
              <button
                className="captcha-image-refresh"
                type="button"
                aria-label={t("captchaRefresh")}
                disabled={modalControlsDisabled || actionState.pending}
                onClick={() => void start(false)}
              >
                <img
                  className="captcha-image-text"
                  src={challenge.imageDataUrl}
                  width={challenge.width}
                  height={challenge.height}
                  alt={t("captchaVisualChallengeAlt")}
                />
              </button>
            </Tooltip>
          </div>
        )}

        {challenge?.type === "AUDIO" && (
          <div className="captcha-answer captcha-answer-audio">
            <audio
              ref={audioRef}
              className="captcha-audio-element"
              preload="auto"
              src={challenge.audioDataUrl}
              onPlay={() => setAudioPlaying(true)}
              onPause={() => setAudioPlaying(false)}
              onEnded={() => setAudioPlaying(false)}
            >
              {t("captchaAudioUnsupported")}
            </audio>
            <Input
              className="captcha-answer-input"
              aria-label={t("captchaDigitAnswer")}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={6}
              placeholder={t("captchaAnswerPlaceholder")}
              value={answer}
              disabled={modalControlsDisabled || actionState.pending}
              onChange={event => updateAnswer(event.target.value, true)}
              onPressEnter={() => { void submitModalCodeAttempt(); }}
            />
            <Tooltip title={audioPlayTooltip}>
              <Button
                className={`captcha-icon-btn${audioPlaying ? " captcha-icon-btn--playing" : ""}`}
                aria-label={t("captchaAudioVerification")}
                icon={audioPlaying ? <PauseOutlined /> : <SoundFilled />}
                disabled={modalControlsDisabled || actionState.pending}
                onClick={toggleAudioPlayback}
              />
            </Tooltip>
          </div>
        )}
      </div>
    </Modal>
  );

  if (mode === "panel") {
    return renderVerificationModal();
  }

  if (isSliderLoginFlow) {
    return (
      <section
        aria-label={t("captchaHumanVerification")}
        className="captcha-panel captcha-panel-login"
      >
        {preVerified ? (
          <div className="captcha-slider-trigger captcha-slider-trigger--verified" role="status">
            <span className="captcha-slider-trigger-main">
              <CheckCircleFilled className="captcha-slider-trigger-icon" />
              <span className="captcha-slider-trigger-label">{t("captchaVerified")}</span>
            </span>
            <Tooltip title={t("captchaRefresh")}>
              <button
                type="button"
                className="captcha-slider-trigger-reset"
                aria-label={t("captchaRefresh")}
                disabled={disabled}
                onClick={openSliderModal}
              >
                <ReloadOutlined />
              </button>
            </Tooltip>
          </div>
        ) : (
          <button
            type="button"
            className="captcha-slider-trigger"
            data-testid="password-login-captcha-slider-trigger"
            disabled={disabled}
            onClick={openSliderModal}
          >
            <span className="captcha-slider-trigger-main">
              <SafetyCertificateOutlined className="captcha-slider-trigger-icon" />
              <span className="captcha-slider-trigger-label">{t("captchaClickToVerify")}</span>
            </span>
            <RightOutlined className="captcha-slider-trigger-arrow" />
          </button>
        )}
        {usePopupModal && renderVerificationModal()}
      </section>
    );
  }

  const compactLoading = !challenge && (actionState.pending || !loadAttempted);
  const compactRetry = Boolean(!challenge && !compactLoading);

  return (
    <section
      aria-label={t("captchaHumanVerification")}
      className="captcha-panel captcha-panel-login"
    >
      <FeedbackBubble id="captcha-error" content={actionState.error ? t(actionState.error as MessageKey) : undefined} />
      {compactLoading && (
        <div className="captcha-answer captcha-answer-loading" role="status" aria-label={t("loading")}>
          <div className="captcha-answer-input-slot"><Skeleton.Input active block /></div>
          <div className="captcha-image-slot"><Skeleton.Button active block /></div>
        </div>
      )}
      {compactRetry && (
        <div className="captcha-answer">
          <Input
            className="captcha-answer-input"
            aria-label={t("captchaDigitAnswer")}
            disabled
            placeholder={t("captchaAnswerPlaceholder")}
          />
          <Tooltip title={t("retry")}>
            <Button
              className="captcha-icon-btn"
              data-testid="password-login-captcha-retry"
              aria-label={t("retry")}
              icon={<ReloadOutlined />}
              disabled={disabled || actionState.pending}
              onClick={() => void start(false)}
            />
          </Tooltip>
        </div>
      )}
      {challenge?.type === "IMAGE_TEXT" && (
        <div className="captcha-answer">
          <Input
            className="captcha-answer-input"
            aria-label={t("captchaDigitAnswer")}
            data-testid="password-login-captcha-answer"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={6}
            placeholder={t("captchaAnswerPlaceholder")}
            value={answer}
            disabled={disabled || actionState.pending}
            onChange={event => updateAnswer(event.target.value, false)}
          />
          <Tooltip title={t("captchaRefresh")}>
            <button
              className="captcha-image-refresh"
              type="button"
              aria-label={t("captchaRefresh")}
              data-testid="password-login-captcha-image-refresh"
              disabled={disabled || actionState.pending}
              onClick={() => void start(false)}
            >
              <img
                className="captcha-image-text"
                src={challenge.imageDataUrl}
                width={challenge.width}
                height={challenge.height}
                alt={t("captchaVisualChallengeAlt")}
              />
            </button>
          </Tooltip>
          {hasAccessibleAlternative && (
            <Tooltip title={t("captchaAudioVerification")}>
              <Button
                className="captcha-icon-btn"
                data-testid="password-login-captcha-audio-switch"
                aria-label={t("captchaAudioVerification")}
                icon={<SoundOutlined />}
                loading={actionState.pending}
                disabled={disabled}
                onClick={() => {
                  autoPlayAudioRef.current = true;
                  void start(true);
                }}
              />
            </Tooltip>
          )}
        </div>
      )}
      {challenge?.type === "AUDIO" && (
        <div className="captcha-answer captcha-answer-audio">
          <audio
            ref={audioRef}
            className="captcha-audio-element"
            preload="auto"
            src={challenge.audioDataUrl}
            onPlay={() => setAudioPlaying(true)}
            onPause={() => setAudioPlaying(false)}
            onEnded={() => setAudioPlaying(false)}
          >
            {t("captchaAudioUnsupported")}
          </audio>
          <Input
            className="captcha-answer-input"
            aria-label={t("captchaDigitAnswer")}
            data-testid="password-login-captcha-answer"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={6}
            placeholder={t("captchaAnswerPlaceholder")}
            value={answer}
            disabled={disabled || actionState.pending}
            onChange={event => updateAnswer(event.target.value, false)}
          />
          <Tooltip title={audioPlayTooltip}>
            <Button
              className={`captcha-icon-btn${audioPlaying ? " captcha-icon-btn--playing" : ""}`}
              data-testid="password-login-captcha-audio-play"
              aria-label={t("captchaAudioVerification")}
              icon={audioPlaying ? <PauseOutlined /> : <SoundFilled />}
              disabled={disabled || actionState.pending}
              onClick={toggleAudioPlayback}
            />
          </Tooltip>
          <Tooltip title={t("captchaRefresh")}>
            <Button
              className="captcha-icon-btn"
              data-testid="password-login-captcha-audio-refresh"
              aria-label={t("captchaRefresh")}
              icon={<ReloadOutlined />}
              loading={actionState.pending}
              disabled={disabled}
              onClick={() => {
                autoPlayAudioRef.current = true;
                void start(true);
              }}
            />
          </Tooltip>
          <Tooltip title={t("captchaVisualVerification")}>
            <Button
              className="captcha-icon-btn"
              data-testid="password-login-captcha-visual-switch"
              aria-label={t("captchaVisualVerification")}
              icon={<PictureOutlined />}
              disabled={disabled || actionState.pending}
              onClick={() => {
                autoPlayAudioRef.current = false;
                void start(false);
              }}
            />
          </Tooltip>
        </div>
      )}
    </section>
  );
});

function resolveAudioLanguage(locale: string): { languageKey: MessageKey; fallback: boolean } {
  if (locale.toLowerCase().startsWith("zh")) return { languageKey: "captchaAudioLanguageChinese", fallback: false };
  if (locale.toLowerCase().startsWith("en")) return { languageKey: "captchaAudioLanguageEnglish", fallback: false };
  return { languageKey: "captchaAudioLanguageEnglish", fallback: true };
}
