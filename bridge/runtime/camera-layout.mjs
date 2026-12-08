// Device heights in the editor's original camera coordinate system.
const heights = /** @type {Record<string,number>} */ ({
  iphoneair:675, iphone18pro:646, iphone18promax:692, iphoneduo:610,
  iphone17:632, iphone17pro:646, iphone17promax:694,
});

/** @param {string} [modelId] */
export function nominalDeviceHeight(modelId) {
  return heights[modelId || 'iphoneair'] ?? heights.iphoneair;
}
