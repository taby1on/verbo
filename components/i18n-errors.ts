const messages = [
  ["请在安全的 Verbo 网页中打开此工程。", "Open the project in a secure Verbo editor."],
  ["工程链接无效。", "Invalid project link."],
  ["请允许浏览器读取本机工程，或让 Agent 生成新链接。", "Allow access to the local project in your browser, or request a new project link."],
  ["请关闭其他旧版 Offset Studio 标签页，再刷新此页以升级工程库。", "Close older Offset Studio tabs, then reload this tab to upgrade your projects."],
  ["当前工作室没有此工程使用的设备模型。", "This project uses a device that is unavailable in this studio."],
  ["工程内的素材已损坏，或当前浏览器不支持此格式。", "The project contains damaged or unsupported media."],
  ["设备模型列表读取失败。", "Could not load the device catalog."],
  ["3D 预览正在载入，请稍后重试。", "The 3D preview is loading. Try again in a moment."],
  ["请等候预览载入后再次导出。", "Wait for the preview to load, then export again."],
  ["浏览器无法创建导出画布", "The browser could not create an export canvas."],
  ["设备画面尚未就绪", "The device preview is not ready."],
  ["图片编码失败", "The image could not be encoded."],
  ["未能生成视频", "The video could not be generated."],
  ["当前浏览器缺少 H.264 编码器。请在支持 H.264 编码的 Chrome 或 Safari 中导出。", "H.264 encoding is unavailable. Export in a version of Chrome or Safari that supports H.264."],
  ["当前请求的分辨率或帧率不受浏览器的 H.264 编码器支持。请降低分辨率或帧率。", "The browser’s H.264 encoder does not support this resolution or frame rate. Choose a lower resolution or frame rate."],
  ["请选择图片或视频文件", "Choose an image or video file"],
  ["请输入有效的项目链接", "Enter a valid project link"],
  ["素材读取失败", "Couldn’t read the media"],
  ["平板屏幕素材无法读取", "Couldn’t read the media for the tablet display."],
  ["视频定位超时", "Seeking in the video timed out."],
  ["视频读取超时", "Loading the video timed out."],
  ["浏览器无法解码此视频", "The browser could not decode this video."],
  ["请选择浏览器支持的图片或视频文件", "Choose an image or video format supported by your browser."],
  ["模型中没有可见网格", "The device model contains no visible meshes."],
  ["模型包围盒无效", "The device has invalid model bounds."],
  ["设备暂不可用。", "Device unavailable."],
  ["模型渲染发生错误。", "The device could not be rendered."],
  ["模型查看器暂时无法启动。", "The device preview could not start."],
  ["当前画面暂不可截图，请重新载入模型。", "The current frame could not be captured. Reload the device."],
  ["请等待模型载入后再保存。", "Wait for the device to load before saving."],
  ["已有导出任务正在运行。", "A frame export is already running."],
  ["输出尺寸超过了 GPU 支持的上限。", "The requested render size exceeds the GPU framebuffer limit."],
  ["GPU 显存不足，请尝试较低的输出尺寸。", "The GPU could not allocate the requested output size."],
  ["导出时 GPU 连接中断。", "The GPU context was lost during export."],
  ["工程存储操作失败。", "Project storage operation failed"],
  ["工程素材缺失。", "Project media is missing"],
  ["找不到该工程。", "Project not found"],
  ["请输入工程名称。", "Project name is required"],
  ["文件不是有效的 .verb 工程，或文件已损坏。", "Invalid .verb project"],
  ["当前编辑器无法打开此版本的 .verb 文件。", "Unsupported .verb version"],
  ["示例图片未能写入工程。", "Could not include the sample image in the project"],
  ["示例图片不可用。", "Sample image unavailable"],
  ["工程描述数据超出大小限制。", "Project metadata is too large"],
] as const;
const byMessage = new Map<string, readonly [string,string]>(messages.flatMap(pair => [
  [pair[0], pair] as const, [pair[1], pair] as const,
]));

export function localizeError(locale: "zh"|"en", error: unknown, fallback?: string): string {
  const message = typeof error === "string" ? error : error instanceof Error ? error.message : "";
  const translation = byMessage.get(message);
  if (translation) return translation[locale === "zh" ? 0 : 1];
  if (locale === "en") {
    const status = /^模型读取失败（(\d+)）$/.exec(message);
    if (status) return "Could not load the device model (HTTP " + status[1] + ").";
    const unavailable = /^(.+) 暂时无法载入。可以重试，或切换其他机型。$/.exec(message);
    if (unavailable) return unavailable[1] + " could not be loaded. Retry or select another device.";
  }
  return message || fallback || (locale === "zh" ? "操作未完成，请重试。" : "The operation could not be completed. Try again.");
}
