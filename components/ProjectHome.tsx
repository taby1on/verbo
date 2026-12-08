"use client";

import { useRef, useState, type FormEvent } from "react";
import { SettingsButton, useLocale } from "./i18n";
import { renderDimensions } from "./render-options";
import { ShotIllustration } from "./ShotIllustration";
import type { ProjectSummary } from "./project";

type HomeProps = {
  projects: ProjectSummary[];
  activeId: string;
  busy: boolean;
  onOpen: (id: string) => void;
  onCreate: () => void;
  onImport: (file: File) => void;
  onRename: (id: string, name: string) => Promise<void>;
};

function HomeIcon({name}: {name: string}) {
  return <img className="of-icon" src={"/flows/"+name+".svg"} width={17} height={17} alt="" />;
}

function ProjectCover({project}: {project: ProjectSummary}) {
  if (project.thumbnail) return <img alt="" src={project.thumbnail}/>;
  return <ShotIllustration frame={project.firstFrame} modelId={project.device} aspect={project.aspect}/>;
}

function ProjectRow({project, onOpen, onRename, busy}: Pick<HomeProps, "onOpen"|"onRename"|"busy"> & {project: ProjectSummary}) {
  const {locale, t} = useLocale();
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState("");
  const renaming = useRef(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const date = new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en", {dateStyle:"medium", timeStyle:"short"}).format(project.updatedAt);
  function finish() {
    setDraft(null);
    setError("");
    requestAnimationFrame(() => editButton.current?.focus());
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (draft === null || renaming.current) return;
    if (!draft.trim()) {setError(t("请输入工程名称", "Enter a project name")); return;}
    renaming.current = true;
    try {
      await onRename(project.id, draft.trim());
      finish();
    } catch {
      setError(t("未能保存名称，请重试。", "Couldn’t save the name. Try again."));
    } finally {renaming.current = false;}
  }
  return <li className="of-library-row">
    {draft === null ? <>
      <button className="of-row-open" disabled={busy} onClick={()=>onOpen(project.id)} aria-label={t("打开 ", "Open ")+project.name}>
        <span className="of-row-thumb"><ProjectCover project={project}/></span>
        <span>{project.name}</span>
      </button>
      <span className="of-row-date">{date}</span>
      <button className="of-row-rename" ref={editButton} disabled={busy} aria-label={t("重命名 ", "Rename ")+project.name} onClick={()=>setDraft(project.name)}>{t("重命名", "Rename")}</button>
    </> : <form className="of-rename-form" onSubmit={submit}>
      <input autoFocus onFocus={e=>e.target.select()} aria-label={t("工程名称","Project name")} value={draft} maxLength={160}
        onChange={e=>{setDraft(e.target.value);setError("")}} onKeyDown={e=>{if(e.key==="Escape"){e.preventDefault();finish();}}}/>
      <button type="submit" disabled={busy}>{t("保存", "Save")}</button>
      <button type="button" disabled={busy} onClick={finish}>{t("取消", "Cancel")}</button>
      {error&&<span role="alert" className="of-rename-error">{error}</span>}
    </form>}
  </li>;
}

export function ProjectHome({projects, activeId, busy, onOpen, onCreate, onImport, onRename}: HomeProps) {
  const {t} = useLocale();
  const picker = useRef<HTMLInputElement>(null);
  const latest = projects[0];
  const dimensions = latest && renderDimensions(latest.aspect, latest.renderOptions.resolution);
  return <main className="of-home">
    <header className="of-home-nav">
      <span aria-current="page"><HomeIcon name="home"/>{t("主页","Home")}</span>
      <button disabled={busy} onClick={()=>onOpen(activeId)} aria-label={t("打开工作区","Open workspace")} title={t("工作区","Workspace")}><HomeIcon name="folder"/></button>
      <SettingsButton/>
    </header>
    <div className="of-recent">
      <section aria-labelledby="latest-title">
        <div className="of-recent-title"><h1 id="latest-title">{t("最近工程","Latest project")}</h1>
          <div className="of-home-actions">
            <button disabled={busy} onClick={onCreate}>{t("新建工程","New project")}</button>
            <button className="of-import-project" disabled={busy} onClick={()=>picker.current?.click()}><HomeIcon name="import-icon"/>{t("导入工程","Import project")}</button>
            <input type="file" hidden ref={picker} accept=".verb" aria-label={t("选择 .verb 工程","Choose a .verb project")} onChange={event=>{
              const file=event.target.files?.[0];event.target.value="";if(file)onImport(file);
            }}/>
          </div>
        </div>
        {latest && dimensions && <article className="of-project">
          <button className="of-cover" disabled={busy} aria-label={t("打开最近工程","Open latest project")} onClick={()=>onOpen(latest.id)}>
            <ProjectCover project={latest}/>
          </button>
          <div className="of-project-details"><h2>{latest.name}</h2>
            <dl><dt>{t("画布","Canvas")}</dt><dd>{dimensions.join(" × ")}</dd><dt>{t("帧率","Frame rate")}</dt><dd>{latest.renderOptions.fps} fps</dd></dl>
            <button disabled={busy} onClick={()=>onOpen(latest.id)}>{t("打开工程","Open project")}</button>
          </div>
        </article>}
      </section>
      <section className="of-library" aria-labelledby="library-title"><h2 id="library-title">{t("所有工程","All projects")}</h2>
        <ul>{projects.map(project=><ProjectRow key={project.id} {...{project,onOpen,onRename,busy}}/>)}</ul>
      </section>
    </div>
  </main>;
}
