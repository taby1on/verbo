type Device = {id: string; name: string};

export async function loadDeviceCatalog(): Promise<{models: Device[]; defaultDevice: string}> {
  const error = new Error("Could not load the device catalog.");
  const response = await fetch("/phone-stage/catalog.json", {cache: "no-store"}).catch(() => {throw error;});
  if (!response.ok) throw error;
  const data = await response.json().catch(() => {throw error;});
  if (data?.schemaVersion !== 2 || !Array.isArray(data.models)) throw error;
  const models: Device[] = data.models;
  if (!models.length || models.some(m => !m || typeof m.id !== "string" || !m.id || typeof m.name !== "string")) throw error;
  const preferred = models.find(m => m.id === data.defaultDevice) ?? models.find(m => m.id === "iphoneair") ?? models[0];
  return {models, defaultDevice: preferred.id};
}
