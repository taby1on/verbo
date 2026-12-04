// This inspector runs inside the same-origin stage, outside React.
const english = {
  '隐藏灯光调试面板':'Studio lighting inspector', '灯位调整':'Studio lighting', '关闭灯光面板':'Close lighting inspector',
  'X 向右 · Y 向上 · Z 朝屏幕正面。可在面板外拖动模型检查反光。灯箱只参与反射，不出现在纯色背景上。':
    'X points right, Y up, and Z toward the screen. Rotate the device to inspect the reflected light boxes.',
  '整体环境':'Environment', '环境反射总强度':'Environment reflection intensity', '反射房间底光':'Room light intensity', '反射房间底色':'Room color',
  '全部开启':'Enable all', '全部关闭':'Disable all',
  '“单独看”只隔离以下八个灯位，房间底光仍独立生效。关闭面板会恢复单独查看前的开关状态。':
    'Solo isolates one of the eight lights while preserving the room light. Closing this panel restores the previous light switches.',
  '玻璃反射 · 4 个灯箱':'Glass reflections · 4 light boxes', '机身照明 · 4 个灯位':'Device lighting · 4 lights',
  '位置与尺寸使用独立的反射环境坐标，原点在环境中心。强度为灯箱辐射值。':
    'Position and size use reflection-space coordinates, centered on the environment. Intensity controls light box radiance.',
  '位置与目标以手机中心为原点，按模型包围盒对角线归一化；半球柔光使用方向向量。强度与灯箱辐射值单位不同。':
    'Position and target are relative to the device center and normalized by its bounding diagonal. Hemisphere lights use a direction vector.',
  '半球柔光':'Hemisphere', '平行光':'Directional', '反射灯箱':'Reflection box', '环境柔光':'Ambient light', '机身主光':'Key light',
  '机身补光':'Fill light', '机身轮廓光':'Rim light', '玻璃长条主反光':'Glass key strip', '玻璃细条边缘反光':'Glass edge strip',
  '玻璃顶部柔光箱':'Glass overhead box', '玻璃后侧反光条':'Glass rear strip',
  '单独看':'Solo', '退出单独看':'End solo', '开启':'On', '关闭':'Off', '启用':'Enable ',
  '调整参数':'Adjust parameters', '强度':'Intensity', '天空颜色':'Sky color', '灯光颜色':'Light color', '地面颜色':'Ground color',
  '位置':'Position', '灯箱尺寸':'Box size', '宽':'Width', '高':'Height', '方向':'Direction', '目标点':'Target', '半球朝向':'Hemisphere direction', '朝向坐标':'Target coordinates',
  '反射环境更新失败，画面仍使用上一版本':'Reflection update failed. The previous lighting is still visible.',
  '正在更新反射…':'Updating reflections…', '调整已保存到本机':'Saved on this device', '调整仅在当前会话生效':'Applied for this session',
  '导出失败：':'Export failed: ', '导入失败：':'Import failed: ', '配置文件不能超过 128 KB':'Choose a file under 128 KB.',
  '请选择 version 1 的灯光配置 JSON':'Choose a version 1 lighting JSON file.',
  '灯光配置需要 JSON 对象':'Lighting settings must be a JSON object.', '不支持这个灯光配置版本':'Unsupported lighting format.',
  '此环境无法保存，当前调整仍然生效':'Storage unavailable. Changes apply for this session.',
  '无法读取保存的灯光配置：':'Could not read saved lighting: ', '保存失败，当前调整仍然生效：':'Could not save lighting: ',
  '导出配置':'Export settings', '导入配置':'Import settings', '恢复默认':'Reset to defaults',
  '⌘ / Ctrl + Shift + L 开关 · Esc 关闭':'⌘ / Ctrl + Shift + L to toggle · Esc to close'
};

export function createLightingLanguage() {
  let root = document.documentElement;
  try { root = window.parent.document.documentElement; } catch { /* Standalone stage. */ }
  let bindings = [];
  let observer;
  const t = value => root.lang.startsWith('en') ? english[value] ?? value : value;

  function bind(node, value, attribute) {
    const update = () => {
      const text = typeof value === 'function' ? value() : t(value);
      if (attribute) node.setAttribute(attribute, text);
      else node.textContent = text;
    };
    update();
    bindings.push(update);
  }
  function watch(sync) {
    observer = new MutationObserver(() => {
      for (const update of bindings) update();
      sync();
    });
    observer.observe(root, {attributes:true, attributeFilter:['lang']});
  }
  function dispose() {
    observer?.disconnect();
    observer = undefined;
    bindings = [];
  }
  return { t, bind, watch, dispose };
}
