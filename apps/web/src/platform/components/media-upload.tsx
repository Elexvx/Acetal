/**
 * 全局统一的拖拽上传组件：提供带比例裁剪与框内预览的图片上传框（ImageUploadBox），以及支持拖拽与选中预览的通用文件上传框（FileDropUpload）。
 * Globally unified drag-and-drop upload components: ImageUploadBox (with aspect-ratio cropping modal and in-box preview) and FileDropUpload (with drag-and-drop and selected-file preview).
 */
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { App, Button, Modal, Slider, Space, Spin, Tag, Tooltip, Typography } from "antd";
import {
  CloudUploadOutlined,
  DeleteOutlined,
  EyeOutlined,
  FileExcelOutlined,
  FileImageOutlined,
  FileOutlined,
  FilePdfOutlined,
  FileTextOutlined,
  FileWordOutlined,
  FileZipOutlined,
  InboxOutlined,
  RotateRightOutlined,
  ScissorOutlined,
  UndoOutlined,
  UploadOutlined,
  ZoomInOutlined,
  ZoomOutOutlined,
} from "@ant-design/icons";
import { usePreferences } from "@/platform/providers";

export interface AspectPreset {
  readonly label: string;
  readonly value: number | null;
}

export interface ImageUploadBoxProps {
  value?: string;
  previewAlt?: string;
  accept?: string;
  aspect?: number | null;
  aspectLabel?: string;
  aspectPresets?: readonly AspectPreset[];
  shape?: "rect" | "round";
  boxVariant?: "square" | "wide" | "banner";
  maxSizeBytes?: number;
  maxOutputWidth?: number;
  disabled?: boolean;
  uploading?: boolean;
  removable?: boolean;
  hint?: string;
  emptyTitle?: string;
  testId?: string;
  onUpload: (file: File) => void | Promise<void>;
  onRemove?: () => void | Promise<void>;
  onValidationError?: (reason: "type" | "size") => void;
}

export interface FileDropUploadProps {
  file?: File | null;
  files?: readonly File[];
  multiple?: boolean;
  fileName?: string;
  accept?: string;
  maxSizeBytes?: number;
  disabled?: boolean;
  uploading?: boolean;
  uploadStatusText?: string;
  title?: string;
  hint?: string;
  ariaLabel?: string;
  enableImageCrop?: boolean;
  onSelect?: (file: File) => void | Promise<void>;
  onSelectMultiple?: (files: File[]) => void | Promise<void>;
  onRemove?: () => void;
  onRemoveAt?: (index: number) => void;
  onClearAll?: () => void;
  onReplaceAt?: (index: number, file: File) => void;
  onValidationError?: (reason: "type" | "size", file: File) => void;
}

function useUploadCopy() {
  const { locale } = usePreferences();
  const isZh = locale.toLowerCase().startsWith("zh");
  const isTw = locale.toLowerCase().includes("tw") || locale.toLowerCase().includes("hk");
  if (isTw) {
    return {
      dropImage: "點擊或拖曳圖片到此處上傳",
      dropFile: "點擊或將檔案拖曳到此區域上傳",
      dropFiles: "點擊或將檔案拖曳到此區域上傳（支援批次多選）",
      addMoreFiles: "點擊或拖曳以繼續新增檔案",
      clearAll: "清空",
      selectedCount: (count: number) => `已選 ${count} 個檔案`,
      replace: "重新上傳",
      remove: "移除",
      preview: "預覽大圖",
      cropTitle: "裁剪圖片",
      cropConfirm: "確定裁剪並上傳",
      cropSkip: "直接上傳原圖",
      cancel: "取消",
      rotate: "旋轉 90°",
      reset: "重置",
      zoom: "縮放",
      freeRatio: "原比例",
      dragHint: "拖曳圖片調整位置，滾輪或滑桿縮放",
      uploading: "上傳中…",
      cropBtn: "裁剪",
      replaceFile: "更換檔案",
      imageTooLarge: (limit: string) => `圖片大小不能超過 ${limit}`,
      fileTooLarge: (limit: string) => `檔案大小不能超過 ${limit}`,
      invalidImageType: "請選擇支援的圖片格式",
    };
  }
  if (isZh) {
    return {
      dropImage: "点击或拖拽图片到此处上传",
      dropFile: "点击或将文件拖拽到此区域上传",
      dropFiles: "点击或将文件拖拽到此区域上传（支持批量多选）",
      addMoreFiles: "点击或拖拽以继续添加文件",
      clearAll: "清空",
      selectedCount: (count: number) => `已选 ${count} 个文件`,
      replace: "重新上传",
      remove: "移除",
      preview: "预览大图",
      cropTitle: "裁剪图片",
      cropConfirm: "确定裁剪并上传",
      cropSkip: "直接上传原图",
      cancel: "取消",
      rotate: "旋转 90°",
      reset: "重置",
      zoom: "缩放",
      freeRatio: "原比例",
      dragHint: "拖动图片调整位置，滚轮或滑块缩放",
      uploading: "上传中…",
      cropBtn: "裁剪",
      replaceFile: "更换文件",
      imageTooLarge: (limit: string) => `图片大小不能超过 ${limit}`,
      fileTooLarge: (limit: string) => `文件大小不能超过 ${limit}`,
      invalidImageType: "请选择支持的图片格式",
    };
  }
  return {
    dropImage: "Click or drag image here to upload",
    dropFile: "Click or drag file to this area to upload",
    dropFiles: "Click or drag files here to upload (batch supported)",
    addMoreFiles: "Click or drag to add more files",
    clearAll: "Clear",
    selectedCount: (count: number) => `${count} file${count === 1 ? "" : "s"} selected`,
    replace: "Replace",
    remove: "Remove",
    preview: "Preview",
    cropTitle: "Crop image",
    cropConfirm: "Crop & Upload",
    cropSkip: "Upload original",
    cancel: "Cancel",
    rotate: "Rotate 90°",
    reset: "Reset",
    zoom: "Zoom",
    freeRatio: "Original",
    dragHint: "Drag image to reposition, scroll or slide to zoom",
    uploading: "Uploading…",
    cropBtn: "Crop",
    replaceFile: "Replace file",
    imageTooLarge: (limit: string) => `Image must not exceed ${limit}`,
    fileTooLarge: (limit: string) => `File must not exceed ${limit}`,
    invalidImageType: "Please choose a supported image format",
  };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatLimitBytes(bytes: number): string {
  const mib = 1024 * 1024;
  if (bytes >= mib) {
    const value = bytes / mib;
    return `${Number.isInteger(value) ? value : value.toFixed(1)} MiB`;
  }
  if (bytes >= 1024) {
    const value = bytes / 1024;
    return `${Number.isInteger(value) ? value : value.toFixed(1)} KiB`;
  }
  return `${bytes} B`;
}

function fileIconFor(name: string) {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"].includes(ext)) return <FileImageOutlined />;
  if (["xls", "xlsx", "csv"].includes(ext)) return <FileExcelOutlined />;
  if (["doc", "docx"].includes(ext)) return <FileWordOutlined />;
  if (ext === "pdf") return <FilePdfOutlined />;
  if (["zip", "rar", "7z", "tar", "gz"].includes(ext)) return <FileZipOutlined />;
  if (["json", "txt", "md", "xml", "yml", "yaml"].includes(ext)) return <FileTextOutlined />;
  return <FileOutlined />;
}

function matchesAccept(file: File, accept?: string): boolean {
  if (!accept || !accept.trim()) return true;
  const tokens = accept.split(",").map(item => item.trim().toLowerCase()).filter(Boolean);
  if (tokens.length === 0) return true;
  const fileName = file.name.toLowerCase();
  const fileType = (file.type || "").toLowerCase();
  return tokens.some(token => {
    if (token === "*/*") return true;
    if (token.startsWith(".")) return fileName.endsWith(token);
    if (token.endsWith("/*")) return fileType.startsWith(token.slice(0, -1));
    return fileType === token;
  });
}

const STAGE_WIDTH = 440;
const STAGE_HEIGHT = 320;
const STAGE_PADDING = 24;

interface ImageCropModalProps {
  file: File | null;
  aspect: number | null;
  aspectPresets?: readonly AspectPreset[];
  shape?: "rect" | "round";
  maxOutputWidth?: number;
  onCancel: () => void;
  onConfirm: (croppedFile: File) => void;
  onSkipCrop?: (originalFile: File) => void;
}

export function ImageCropModal({
  file,
  aspect,
  aspectPresets,
  shape = "rect",
  maxOutputWidth = 1920,
  onCancel,
  onConfirm,
  onSkipCrop,
}: ImageCropModalProps) {
  const copy = useUploadCopy();
  const [imageUrl, setImageUrl] = useState<string>("");
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({ w: 1, h: 1 });
  const [activeAspect, setActiveAspect] = useState<number | null>(aspect);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [exporting, setExporting] = useState(false);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; originX: number; originY: number } | null>(null);

  useEffect(() => {
    setActiveAspect(aspect);
    setZoom(1);
    setRotation(0);
    setOffset({ x: 0, y: 0 });
    if (!file) {
      setImageUrl("");
      return;
    }
    const url = URL.createObjectURL(file);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file, aspect]);

  const rotatedSize = useMemo(() => {
    const swapped = rotation % 180 !== 0;
    return {
      w: swapped ? naturalSize.h : naturalSize.w,
      h: swapped ? naturalSize.w : naturalSize.h,
    };
  }, [naturalSize, rotation]);

  const effectiveAspect = activeAspect ?? (rotatedSize.w / Math.max(1, rotatedSize.h));

  const cropBox = useMemo(() => {
    const maxW = STAGE_WIDTH - STAGE_PADDING * 2;
    const maxH = STAGE_HEIGHT - STAGE_PADDING * 2;
    let w = maxW;
    let h = w / Math.max(0.1, effectiveAspect);
    if (h > maxH) {
      h = maxH;
      w = h * effectiveAspect;
    }
    return { w: Math.round(w), h: Math.round(h) };
  }, [effectiveAspect]);

  const baseScale = useMemo(() => {
    return Math.max(cropBox.w / Math.max(1, rotatedSize.w), cropBox.h / Math.max(1, rotatedSize.h));
  }, [cropBox.w, cropBox.h, rotatedSize.w, rotatedSize.h]);

  const displayScale = baseScale * zoom;

  const clampOffset = (x: number, y: number, nextScale = displayScale) => {
    const maxX = Math.max(0, (rotatedSize.w * nextScale - cropBox.w) / 2);
    const maxY = Math.max(0, (rotatedSize.h * nextScale - cropBox.h) / 2);
    return {
      x: Math.min(maxX, Math.max(-maxX, x)),
      y: Math.min(maxY, Math.max(-maxY, y)),
    };
  };

  useEffect(() => {
    const maxX = Math.max(0, (rotatedSize.w * displayScale - cropBox.w) / 2);
    const maxY = Math.max(0, (rotatedSize.h * displayScale - cropBox.h) / 2);
    setOffset(current => ({
      x: Math.min(maxX, Math.max(-maxX, current.x)),
      y: Math.min(maxY, Math.max(-maxY, current.y)),
    }));
  }, [cropBox.w, cropBox.h, displayScale, rotatedSize.w, rotatedSize.h]);

  const outputDimensions = useMemo(() => {
    const srcW = cropBox.w / Math.max(0.0001, displayScale);
    const srcH = cropBox.h / Math.max(0.0001, displayScale);
    const ratio = Math.min(1, maxOutputWidth / Math.max(1, srcW, srcH));
    return {
      w: Math.max(1, Math.round(srcW * ratio)),
      h: Math.max(1, Math.round(srcH * ratio)),
    };
  }, [cropBox.w, cropBox.h, displayScale, maxOutputWidth]);

  const handleConfirm = async () => {
    if (!file || !imageRef.current) return;
    setExporting(true);
    try {
      const img = imageRef.current;
      const outW = outputDimensions.w;
      const outH = outputDimensions.h;
      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        onConfirm(file);
        return;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.save();
      ctx.translate(outW / 2, outH / 2);
      ctx.scale(outW / cropBox.w, outH / cropBox.h);
      ctx.translate(offset.x, offset.y);
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.scale(displayScale, displayScale);
      ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
      ctx.restore();

      const mime = file.type === "image/jpeg" ? "image/jpeg" : "image/png";
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, mime, 0.92));
      if (!blob) {
        onConfirm(file);
        return;
      }
      const nextName = mime === "image/jpeg"
        ? file.name.replace(/\.[^.]+$/, ".jpg")
        : file.name.replace(/\.[^.]+$/, ".png");
      const croppedFile = new File([blob], nextName, { type: mime, lastModified: Date.now() });
      onConfirm(croppedFile);
    } finally {
      setExporting(false);
    }
  };

  return (
    <Modal
      open={Boolean(file)}
      title={copy.cropTitle}
      width={504}
      centered
      destroyOnHidden
      maskClosable={false}
      onCancel={onCancel}
      footer={
        <Space wrap>
          <Button onClick={onCancel} disabled={exporting}>{copy.cancel}</Button>
          {onSkipCrop && file && (
            <Button onClick={() => onSkipCrop(file)} disabled={exporting}>{copy.cropSkip}</Button>
          )}
          <Button type="primary" loading={exporting} onClick={() => void handleConfirm()}>
            {copy.cropConfirm}
          </Button>
        </Space>
      }
    >
      <div className="acetal-crop-body">
        <div
          className="acetal-crop-stage"
          style={{ width: STAGE_WIDTH, height: STAGE_HEIGHT }}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            dragRef.current = {
              pointerId: event.pointerId,
              startX: event.clientX,
              startY: event.clientY,
              originX: offset.x,
              originY: offset.y,
            };
          }}
          onPointerMove={(event) => {
            if (!dragRef.current || dragRef.current.pointerId !== event.pointerId) return;
            const dx = event.clientX - dragRef.current.startX;
            const dy = event.clientY - dragRef.current.startY;
            setOffset(clampOffset(dragRef.current.originX + dx, dragRef.current.originY + dy));
          }}
          onPointerUp={(event) => {
            if (dragRef.current?.pointerId === event.pointerId) {
              dragRef.current = null;
            }
          }}
          onPointerCancel={() => { dragRef.current = null; }}
          onWheel={(event) => {
            event.preventDefault();
            const delta = event.deltaY < 0 ? 0.1 : -0.1;
            setZoom(current => Number(Math.min(3, Math.max(1, current + delta)).toFixed(2)));
          }}
        >
          {imageUrl && (
            <img
              ref={imageRef}
              src={imageUrl}
              alt=""
              draggable={false}
              className="acetal-crop-image"
              onLoad={(event) => {
                const target = event.currentTarget;
                setNaturalSize({
                  w: Math.max(1, target.naturalWidth),
                  h: Math.max(1, target.naturalHeight),
                });
                setOffset({ x: 0, y: 0 });
                setZoom(1);
              }}
              style={{
                width: naturalSize.w,
                height: naturalSize.h,
                transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) rotate(${rotation}deg) scale(${displayScale})`,
              }}
            />
          )}
          <div
            className={`acetal-crop-frame${shape === "round" ? " acetal-crop-frame--round" : ""}`}
            style={{ width: cropBox.w, height: cropBox.h }}
          >
            {shape !== "round" && (
              <>
                <span className="acetal-crop-grid-h" />
                <span className="acetal-crop-grid-v" />
              </>
            )}
          </div>
        </div>

        <div className="acetal-crop-controls">
          <div className="acetal-crop-zoom-row">
            <ZoomOutOutlined />
            <Slider
              min={1}
              max={3}
              step={0.05}
              value={zoom}
              onChange={(val) => setZoom(val)}
              style={{ flex: 1, margin: "0 8px" }}
              tooltip={{ formatter: value => `${Math.round((value ?? 1) * 100)}%` }}
            />
            <ZoomInOutlined />
          </div>

          <div className="acetal-crop-toolbar">
            <Space size={6} wrap>
              {aspectPresets && aspectPresets.length > 0 && aspectPresets.map((preset) => {
                const selected = preset.value === activeAspect;
                return (
                  <Button
                    key={preset.label}
                    size="small"
                    type={selected ? "primary" : "default"}
                    onClick={() => {
                      setActiveAspect(preset.value);
                      setZoom(1);
                      setOffset({ x: 0, y: 0 });
                    }}
                  >
                    {preset.label}
                  </Button>
                );
              })}
            </Space>

            <Space size={6}>
              <Tooltip title={copy.rotate}>
                <Button
                  size="small"
                  icon={<RotateRightOutlined />}
                  onClick={() => setRotation(r => (r + 90) % 360)}
                />
              </Tooltip>
              <Tooltip title={copy.reset}>
                <Button
                  size="small"
                  icon={<UndoOutlined />}
                  onClick={() => {
                    setZoom(1);
                    setRotation(0);
                    setOffset({ x: 0, y: 0 });
                  }}
                />
              </Tooltip>
            </Space>
          </div>

          <div className="acetal-crop-meta">
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>{copy.dragHint}</Typography.Text>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>{outputDimensions.w} × {outputDimensions.h} px</Typography.Text>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export function ImageUploadBox({
  value = "",
  previewAlt = "",
  accept = "image/png,image/jpeg",
  aspect = 1,
  aspectLabel,
  aspectPresets,
  shape = "rect",
  boxVariant = "square",
  maxSizeBytes = 5 * 1024 * 1024,
  maxOutputWidth = 1920,
  disabled = false,
  uploading = false,
  removable = true,
  hint,
  emptyTitle,
  testId,
  onUpload,
  onRemove,
  onValidationError,
}: ImageUploadBoxProps) {
  const copy = useUploadCopy();
  const { message } = App.useApp();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  const reportValidationError = (reason: "type" | "size") => {
    if (onValidationError) {
      onValidationError(reason);
      return;
    }
    void message.error(reason === "size" ? copy.imageTooLarge(formatLimitBytes(maxSizeBytes)) : copy.invalidImageType);
  };

  const handlePickedFile = (file: File | null | undefined) => {
    if (!file || disabled || uploading) return;
    if (!file.type.startsWith("image/") || !matchesAccept(file, accept)) {
      reportValidationError("type");
      return;
    }
    if (file.size > maxSizeBytes) {
      reportValidationError("size");
      return;
    }
    setCropFile(file);
  };

  const triggerPicker = () => {
    if (disabled || uploading) return;
    inputRef.current?.click();
  };

  return (
    <div className="acetal-upload-wrap" data-testid={testId}>
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-label={emptyTitle ?? copy.dropImage}
        aria-disabled={disabled || uploading}
        className={`acetal-image-upload-box acetal-image-upload-box--${boxVariant}${shape === "round" ? " acetal-image-upload-box--round" : ""}${dragging ? " is-dragging" : ""}${disabled ? " is-disabled" : ""}${value ? " has-preview" : ""}`}
        style={typeof aspect === "number" && Number.isFinite(aspect) && aspect > 0 ? { aspectRatio: String(aspect) } : undefined}
        onClick={() => {
          if (!value) triggerPicker();
        }}
        onKeyDown={(event) => {
          if (!value && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            triggerPicker();
          }
        }}
        onDragEnter={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (!disabled && !uploading) setDragging(true);
        }}
        onDragOver={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (!disabled && !uploading) setDragging(true);
        }}
        onDragLeave={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (event.currentTarget === event.target) setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setDragging(false);
          if (disabled || uploading) return;
          const dropped = event.dataTransfer.files?.[0];
          handlePickedFile(dropped);
        }}
      >
        {value ? (
          <>
            <img className="acetal-image-upload-preview" src={value} alt={previewAlt} />
            {!uploading && (
              <div className="acetal-image-upload-overlay">
                <Tooltip title={copy.preview}>
                  <Button
                    type="text"
                    size="small"
                    className="acetal-image-overlay-btn"
                    icon={<EyeOutlined />}
                    aria-label={copy.preview}
                    onClick={(event) => {
                      event.stopPropagation();
                      setPreviewOpen(true);
                    }}
                  />
                </Tooltip>
                {!disabled && (
                  <Tooltip title={copy.replace}>
                    <Button
                      type="text"
                      size="small"
                      className="acetal-image-overlay-btn"
                      icon={<UploadOutlined />}
                      aria-label={copy.replace}
                      onClick={(event) => {
                        event.stopPropagation();
                        triggerPicker();
                      }}
                    />
                  </Tooltip>
                )}
                {!disabled && removable && onRemove && (
                  <Tooltip title={copy.remove}>
                    <Button
                      type="text"
                      size="small"
                      danger
                      className="acetal-image-overlay-btn"
                      icon={<DeleteOutlined />}
                      aria-label={copy.remove}
                      onClick={(event) => {
                        event.stopPropagation();
                        void onRemove();
                      }}
                    />
                  </Tooltip>
                )}
              </div>
            )}
          </>
        ) : (
          <div className="acetal-image-upload-placeholder">
            <CloudUploadOutlined className="acetal-upload-icon" />
            <span className="acetal-upload-title">{emptyTitle ?? copy.dropImage}</span>
            {aspectLabel && <Tag className="acetal-upload-ratio-tag">{aspectLabel}</Tag>}
          </div>
        )}

        {uploading && (
          <div className="acetal-upload-loading-mask" role="status">
            <Spin size="small" />
            <span>{copy.uploading}</span>
          </div>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={accept}
        hidden
        style={{ display: "none" }}
        tabIndex={-1}
        aria-hidden="true"
        disabled={disabled || uploading}
        onChange={(event) => {
          const picked = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          handlePickedFile(picked);
        }}
      />

      {hint && <Typography.Text type="secondary" className="acetal-upload-hint">{hint}</Typography.Text>}

      <ImageCropModal
        file={cropFile}
        aspect={aspect}
        aspectPresets={aspectPresets}
        shape={shape}
        maxOutputWidth={maxOutputWidth}
        onCancel={() => setCropFile(null)}
        onConfirm={(cropped) => {
          setCropFile(null);
          if (cropped.size > maxSizeBytes) {
            reportValidationError("size");
            return;
          }
          void onUpload(cropped);
        }}
        onSkipCrop={(original) => {
          setCropFile(null);
          if (original.size > maxSizeBytes) {
            reportValidationError("size");
            return;
          }
          void onUpload(original);
        }}
      />

      <Modal
        open={previewOpen}
        footer={null}
        centered
        width="auto"
        title={previewAlt || copy.preview}
        onCancel={() => setPreviewOpen(false)}
      >
        {value && (
          <img
            src={value}
            alt={previewAlt}
            style={{ display: "block", maxWidth: "min(80vw, 900px)", maxHeight: "75vh", objectFit: "contain", margin: "0 auto" }}
          />
        )}
      </Modal>
    </div>
  );
}

export function FileDropUpload({
  file = null,
  files,
  multiple = false,
  fileName,
  accept,
  maxSizeBytes,
  disabled = false,
  uploading = false,
  uploadStatusText,
  title,
  hint,
  ariaLabel,
  enableImageCrop = false,
  onSelect,
  onSelectMultiple,
  onRemove,
  onRemoveAt,
  onClearAll,
  onReplaceAt,
  onValidationError,
}: FileDropUploadProps) {
  const copy = useUploadCopy();
  const { message } = App.useApp();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [cropState, setCropState] = useState<{ file: File; index: number | null } | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string>("");

  const multiFiles = multiple ? (files ?? []) : [];
  const isImageFile = Boolean(!multiple && file && file.type.startsWith("image/"));
  const displayName = !multiple ? (file?.name ?? fileName ?? "") : "";
  const hasSelection = multiple ? multiFiles.length > 0 : Boolean(displayName);

  useEffect(() => {
    if (multiple || !file || !file.type.startsWith("image/")) {
      setImagePreviewUrl("");
      return;
    }
    const url = URL.createObjectURL(file);
    setImagePreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file, multiple]);

  const reportSizeError = (oversizedFile: File) => {
    if (onValidationError) {
      onValidationError("size", oversizedFile);
      return;
    }
    if (maxSizeBytes) {
      void message.error(copy.fileTooLarge(formatLimitBytes(maxSizeBytes)));
    }
  };

  const handlePickedList = (fileList: FileList | null | undefined) => {
    if (!fileList || fileList.length === 0 || disabled || uploading) return;
    if (multiple) {
      const matched = Array.from(fileList).filter(item => matchesAccept(item, accept));
      if (matched.length === 0) return;
      const oversized = maxSizeBytes ? matched.filter(item => item.size > maxSizeBytes) : [];
      const valid = maxSizeBytes ? matched.filter(item => item.size <= maxSizeBytes) : matched;
      if (oversized.length > 0) reportSizeError(oversized[0]!);
      if (valid.length === 0) return;
      void onSelectMultiple?.(valid);
      return;
    }
    const picked = fileList[0];
    if (!picked) return;
    if (maxSizeBytes && picked.size > maxSizeBytes) {
      reportSizeError(picked);
      return;
    }
    if (enableImageCrop && picked.type.startsWith("image/")) {
      setCropState({ file: picked, index: null });
      return;
    }
    void onSelect?.(picked);
  };

  const triggerPicker = () => {
    if (disabled || uploading) return;
    inputRef.current?.click();
  };

  const defaultDropTitle = multiple ? copy.dropFiles : copy.dropFile;

  return (
    <div className="acetal-upload-wrap">
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-label={ariaLabel ?? title ?? defaultDropTitle}
        aria-disabled={disabled || uploading}
        className={`acetal-file-drop-box${dragging ? " is-dragging" : ""}${disabled ? " is-disabled" : ""}${!multiple && hasSelection ? " has-selection" : ""}${multiple && hasSelection ? " acetal-file-drop-box--compact" : ""}`}
        onClick={() => {
          if (multiple || !hasSelection) triggerPicker();
        }}
        onKeyDown={(event) => {
          if ((multiple || !hasSelection) && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            triggerPicker();
          }
        }}
        onDragEnter={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (!disabled && !uploading) setDragging(true);
        }}
        onDragOver={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (!disabled && !uploading) setDragging(true);
        }}
        onDragLeave={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (event.currentTarget === event.target) setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setDragging(false);
          if (disabled || uploading) return;
          handlePickedList(event.dataTransfer.files);
        }}
      >
        {!multiple && hasSelection ? (
          <div className="acetal-file-preview-card">
            {isImageFile && imagePreviewUrl ? (
              <img src={imagePreviewUrl} alt={displayName} className="acetal-file-preview-thumb" />
            ) : (
              <div className="acetal-file-preview-icon">{fileIconFor(displayName)}</div>
            )}
            <div className="acetal-file-preview-meta">
              <Typography.Text strong ellipsis={{ tooltip: displayName }} className="acetal-file-preview-name">
                {displayName}
              </Typography.Text>
              {file && (
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {formatBytes(file.size)}
                </Typography.Text>
              )}
            </div>
            <Space size={4} className="acetal-file-preview-actions">
              {enableImageCrop && isImageFile && file && (
                <Button
                  size="small"
                  type="text"
                  icon={<ScissorOutlined />}
                  disabled={disabled || uploading}
                  onClick={(event) => {
                    event.stopPropagation();
                    setCropState({ file, index: null });
                  }}
                >
                  {copy.cropBtn}
                </Button>
              )}
              <Button
                size="small"
                type="text"
                icon={<UploadOutlined />}
                disabled={disabled || uploading}
                onClick={(event) => {
                  event.stopPropagation();
                  triggerPicker();
                }}
              >
                {copy.replaceFile}
              </Button>
              {onRemove && (
                <Button
                  size="small"
                  type="text"
                  danger
                  icon={<DeleteOutlined />}
                  disabled={disabled || uploading}
                  onClick={(event) => {
                    event.stopPropagation();
                    onRemove();
                  }}
                />
              )}
            </Space>
          </div>
        ) : (
          <div className="acetal-file-drop-placeholder">
            <InboxOutlined className="acetal-upload-icon" />
            <span className="acetal-upload-title">{multiple && hasSelection ? copy.addMoreFiles : (title ?? defaultDropTitle)}</span>
            {hint && <span className="acetal-upload-subhint">{hint}</span>}
          </div>
        )}

        {uploading && (
          <div className="acetal-upload-loading-mask" role="status">
            <Spin size="small" />
            <span>{uploadStatusText ?? copy.uploading}</span>
          </div>
        )}
      </div>

      {multiple && multiFiles.length > 0 && (
        <div className="acetal-file-multi-section">
          <div className="acetal-file-multi-header">
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {copy.selectedCount(multiFiles.length)}
            </Typography.Text>
            {onClearAll && (
              <Button
                size="small"
                type="link"
                danger
                disabled={disabled || uploading}
                onClick={onClearAll}
              >
                {copy.clearAll}
              </Button>
            )}
          </div>
          <div className="acetal-file-multi-list">
            {multiFiles.map((item, index) => {
              const itemIsImage = item.type.startsWith("image/");
              return (
                <div key={`${item.name}-${item.size}-${item.lastModified}`} className="acetal-file-multi-row">
                  <div className="acetal-file-multi-icon">{fileIconFor(item.name)}</div>
                  <div className="acetal-file-preview-meta">
                    <Typography.Text ellipsis={{ tooltip: item.name }} className="acetal-file-preview-name">
                      {item.name}
                    </Typography.Text>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {formatBytes(item.size)}
                    </Typography.Text>
                  </div>
                  <Space size={2} className="acetal-file-preview-actions">
                    {enableImageCrop && itemIsImage && onReplaceAt && (
                      <Tooltip title={copy.cropBtn}>
                        <Button
                          size="small"
                          type="text"
                          icon={<ScissorOutlined />}
                          aria-label={`${copy.cropBtn}: ${item.name}`}
                          disabled={disabled || uploading}
                          onClick={() => setCropState({ file: item, index })}
                        />
                      </Tooltip>
                    )}
                    {onRemoveAt && (
                      <Button
                        size="small"
                        type="text"
                        danger
                        icon={<DeleteOutlined />}
                        aria-label={`${copy.remove}: ${item.name}`}
                        disabled={disabled || uploading}
                        onClick={() => onRemoveAt(index)}
                      />
                    )}
                  </Space>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        hidden
        style={{ display: "none" }}
        tabIndex={-1}
        aria-hidden="true"
        disabled={disabled || uploading}
        onChange={(event) => {
          handlePickedList(event.currentTarget.files);
          event.currentTarget.value = "";
        }}
      />

      {enableImageCrop && (
        <ImageCropModal
          file={cropState?.file ?? null}
          aspect={null}
          aspectPresets={[
            { label: copy.freeRatio, value: null },
            { label: "1:1", value: 1 },
            { label: "4:3", value: 4 / 3 },
            { label: "16:9", value: 16 / 9 },
          ]}
          onCancel={() => setCropState(null)}
          onConfirm={(cropped) => {
            const targetIndex = cropState?.index ?? null;
            setCropState(null);
            if (targetIndex !== null) {
              onReplaceAt?.(targetIndex, cropped);
            } else {
              void onSelect?.(cropped);
            }
          }}
          onSkipCrop={(original) => {
            const targetIndex = cropState?.index ?? null;
            setCropState(null);
            if (targetIndex !== null) {
              onReplaceAt?.(targetIndex, original);
            } else {
              void onSelect?.(original);
            }
          }}
        />
      )}
    </div>
  );
}
