/**
 * Framing math shared by the camera controller and its motion: where the view is, where a framing
 * would put it, and what the canvas can actually show.
 */

const NO_PADDING = Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 });

export function gridSize() {
  return canvas?.grid?.size ?? canvas?.dimensions?.size ?? 100;
}

export function getViewportSize() {
  const screen = canvas?.app?.renderer?.screen;
  return { width: screen?.width ?? window.innerWidth, height: screen?.height ?? window.innerHeight };
}

export function getCanvasView() {
  return {
    x: canvas?.stage?.pivot?.x ?? 0,
    y: canvas?.stage?.pivot?.y ?? 0,
    scale: canvas?.stage?.scale?.x ?? 1
  };
}

export function setCanvasView(view) {
  if (typeof canvas?.pan === "function") {
    canvas.pan({ x: view.x, y: view.y, scale: view.scale });
    return true;
  }
  if (canvas?.stage?.pivot && canvas?.stage?.scale) {
    const viewport = getViewportSize();
    canvas.stage.pivot.set(view.x, view.y);
    canvas.stage.scale.set(view.scale, view.scale);
    canvas.stage.position?.set?.(viewport.width / 2, viewport.height / 2);
    return true;
  }
  return false;
}

/**
 * Only an explicit edge allowance extends the scene. The separate composition margins leave
 * room for overlays inside the frame. A tiny scene can require more than the normal zoom cap.
 */
export function clampView(position, settings = {}) {
  const scene = getSceneBounds();
  if (!(scene?.width > 0 && scene.height > 0)) return position;
  const viewport = getViewportSize();
  const bounds = expandGrid(scene, settings.edgePaddingLeft, settings.edgePaddingTop,
    settings.edgePaddingRight, settings.edgePaddingBottom);
  const limits = canvas.dimensions?.scale;
  const min = Math.max(limits?.min ?? 0, viewport.width / bounds.width, viewport.height / bounds.height);
  const max = Math.max(min, limits?.max ?? CONFIG.Canvas.maxZoom ?? 3);
  const scale = clamp(Number(position.scale) || min, min, max);
  const halfWidth = viewport.width / (2 * scale);
  const halfHeight = viewport.height / (2 * scale);
  return {
    x: clamp(Number(position.x) || 0, bounds.x + halfWidth, bounds.x + bounds.width - halfWidth),
    y: clamp(Number(position.y) || 0, bounds.y + halfHeight, bounds.y + bounds.height - halfHeight),
    scale
  };
}

function expandGrid(rect, left, top, right, bottom) {
  const size = gridSize();
  const pixels = spaces => Number.isFinite(spaces * size) && spaces > 0 ? spaces * size : 0;
  const dx = pixels(left), dy = pixels(top);
  return {
    x: rect.x - dx, y: rect.y - dy,
    width: rect.width + dx + pixels(right), height: rect.height + dy + pixels(bottom)
  };
}

/** Grid spaces belong to the map and scale with zoom. Percentages belong to the screen. */
export function paddedFrame(rect, settings, viewport) {
  return {
    bounds: expandGrid(rect, settings.paddingGridSpacesLeft, settings.paddingGridSpacesTop,
      settings.paddingGridSpacesRight, settings.paddingGridSpacesBottom),
    padding: {
      top: clamp(settings.paddingPercentTop || 0, 0, 50) * viewport.height / 100,
      right: clamp(settings.paddingPercentRight || 0, 0, 50) * viewport.width / 100,
      bottom: clamp(settings.paddingPercentBottom || 0, 0, 50) * viewport.height / 100,
      left: clamp(settings.paddingPercentLeft || 0, 0, 50) * viewport.width / 100
    }
  };
}

export { NO_PADDING };

/** The scale at which `bounds` fits (or, with `fill`, covers) the padded viewport. */
export function fitScale(bounds, viewport, padding = NO_PADDING, fill = false) {
  const usableWidth = Math.max(100, viewport.width - padding.left - padding.right);
  const usableHeight = Math.max(100, viewport.height - padding.top - padding.bottom);
  const widthScale = usableWidth / Math.max(1, bounds.width);
  const heightScale = usableHeight / Math.max(1, bounds.height);
  return fill ? Math.max(widthScale, heightScale) : Math.min(widthScale, heightScale);
}

export function centeredPosition(bounds, scale, padding = NO_PADDING) {
  return {
    x: bounds.x + (bounds.width / 2) - ((padding.left - padding.right) / 2 / scale),
    y: bounds.y + (bounds.height / 2) - ((padding.top - padding.bottom) / 2 / scale),
    scale
  };
}

/**
 * The bounds a token is headed for. While a token animates Foundry writes its in-between position onto
 * the document, but `_source` already holds the committed destination, so the camera aims for where
 * the token will stop rather than chasing it along the way.
 */
export function tokenBounds(token) {
  const document = token?.document;
  if (!document) return null;
  const source = document._source ?? document;
  const size = gridSize();
  return {
    x: Number(source.x ?? document.x ?? 0),
    y: Number(source.y ?? document.y ?? 0),
    width: Number(source.width ?? document.width ?? 1) * size,
    height: Number(source.height ?? document.height ?? 1) * size
  };
}

export function unionBounds(bounds) {
  if (!bounds.length) return null;
  const minX = Math.min(...bounds.map(b => b.x));
  const minY = Math.min(...bounds.map(b => b.y));
  const maxX = Math.max(...bounds.map(b => b.x + b.width));
  const maxY = Math.max(...bounds.map(b => b.y + b.height));
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function getSceneBounds() {
  const dimensions = canvas?.dimensions;
  const scene = canvas?.scene;
  if (!dimensions && !scene) return null;
  const rect = dimensions?.sceneRect;
  if (rect) return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  return {
    x: dimensions?.sceneX ?? 0,
    y: dimensions?.sceneY ?? 0,
    width: dimensions?.sceneWidth ?? scene?.width ?? dimensions?.width,
    height: dimensions?.sceneHeight ?? scene?.height ?? dimensions?.height
  };
}

/**
 * True when `bounds` sits inside the central `share` of the given view, measured on each axis. With a
 * share of 1 that is "anywhere on screen"; smaller shares describe a comfort zone around the center.
 */
export function isBoundsInView(bounds, view, share = 1) {
  if (!bounds || !view) return false;
  const viewport = getViewportSize();
  const halfWidth = (viewport.width / 2 / view.scale) * share;
  const halfHeight = (viewport.height / 2 / view.scale) * share;
  return bounds.x >= view.x - halfWidth
    && bounds.x + bounds.width <= view.x + halfWidth
    && bounds.y >= view.y - halfHeight
    && bounds.y + bounds.height <= view.y + halfHeight;
}

/**
 * True while this client is mid-interaction on the canvas (dragging a token, drawing a ruler, placing a
 * preview). The camera stays off the canvas transform until that finishes.
 */
export function isCanvasInteractionBusy() {
  try {
    if (canvas?.activeLayer?.preview?.children?.length) return true;
    if (canvas?.tokens?.preview?.children?.length) return true;
    if (canvas?.controls?.ruler?.active) return true;
    const dragState = interactionDragState();
    if ("currentMouseManager" in canvas) return canvas.currentMouseManager?.state >= dragState;
    return (canvas?.tokens?.placeables ?? []).some(token => Number(token?.mouseInteractionManager?.state) >= dragState);
  } catch (_error) {
    return false;
  }
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function interactionDragState() {
  const states = foundry?.canvas?.interaction?.MouseInteractionManager?.INTERACTION_STATES
    ?? globalThis.MouseInteractionManager?.INTERACTION_STATES;
  return Number(states?.DRAG) || 3;
}
