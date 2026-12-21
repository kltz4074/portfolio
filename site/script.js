// Support both the original standalone data file and generated CMS paths.
const mediaPath = projects.some(p => p.screenshots?.some(s => !s.includes("/"))) ? "retro/media/" : "";
const isFeatured = project => Boolean(project.featured && (project.screenshots?.length || project.cover || project.video?.poster));
const unreleased = project => project.category === "games" && project.status !== "released";
const gallery = projects.filter(isFeatured);
const pointer = matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");

function setupScenes() {
  const backdrop = document.querySelector(".scenes");
  const scenes = gallery.map((project, index) => {
    const scene = createElement("div");
    scene.className = "scene";
    const image = new Image();
    image.alt = "";
    image.classList.toggle("unreleased", unreleased(project));
    image.fetchPriority = index === 0 ? "high" : "low";
    image.onerror = () => {
      scene.hidden = true;
      if (scene.classList.contains("active")) show(0);
    };
    image.src = mediaPath + (project.scene || project.screenshots[0] || project.cover || project.video.poster);
    scene.append(image);
    // Keep both streetlights visible around the central column on wide screens.
    if (project.splitScene) {
      image.classList.add("near");
      const far = image.cloneNode();
      far.className = "far";
      scene.append(far);
    }
    backdrop.append(scene);
    return scene;
  });

  function show(index) {
    if (scenes[index]?.hidden) index = scenes.findIndex(scene => !scene.hidden);
    scenes.forEach((scene, i) => scene.classList.toggle("active", i === index));
  }

  show(0);
  const shelf = document.querySelector("#games");
  shelf.querySelectorAll("article").forEach((article, index) => {
    article.onpointerenter = event => {
      if (pointer.matches && event.pointerType === "mouse") show(index);
    };
    article.onfocusin = event => {
      if (pointer.matches && event.target.matches(":focus-visible")) show(index);
    };
  });
  shelf.onpointerleave = () => show(0);
  shelf.onfocusout = event => {
    if (!shelf.contains(event.relatedTarget)) show(0);
  };

  document.addEventListener("pointermove", event => {
    if (!pointer.matches || event.pointerType !== "mouse") return;
    backdrop.style.setProperty("--x", (0.5 - event.clientX / innerWidth) * 28 + "px");
    backdrop.style.setProperty("--y", (0.5 - event.clientY / innerHeight) * 18 + "px");
  });
}

function linkTo(project) {
  const url = project.links?.[0]?.url;
  const link = createElement(url ? "a" : "span");
  if (url) link.href = url;
  return link;
}

function thumbnail(file, fallback, alt, fallbackAlt) {
  const image = new Image();
  image.alt = alt || "";
  image.loading = "lazy";
  image.onerror = () => {
    if (fallback) {
      image.alt = fallbackAlt || "";
      image.src = fallback;
      fallback = null;
    } else {
      image.replaceWith(createElement("small", "Preview unavailable"));
    }
  };
  image.src = file;
  return image;
}

function renderGames() {
  const games = document.querySelector("#games");
  for (const project of gallery) {
    const card = createElement("article");
    card.classList.toggle("unreleased", unreleased(project));
    const cover = linkTo(project);
    cover.className = "cover";
    const art = createElement("div");
    art.className = "art";
    const screenshot = mediaPath + (project.screenshots[0] || project.video?.poster || project.cover);
    const file = project.cover ? (mediaPath ? "assets/" : "") + project.cover : screenshot;
    const fallbackAlt = project.screenshots.length ? project.screenshotAlts?.[0] : project.posterAlt;
    art.append(thumbnail(file, file !== screenshot ? screenshot : null, project.cover ? project.coverAlt : fallbackAlt, fallbackAlt));
    const title = createElement("h3", project.title);
    if (project.links?.length) cover.title = project.links[0].label;
    cover.append(art, title);
    const preview = createElement("button");
    preview.className = "preview";
    preview.title = project.video ? "Video demo" : project.screenshots.length ? "Screenshots" : "Cover";
    preview.setAttribute("aria-label", "View " + project.title + " " + preview.title.toLowerCase());
    preview.onclick = () => openViewer(project);
    const detail = unreleased(project) ? "Unreleased" : project.highlight;
    card.append(cover, preview, createElement("small", detail || project.tools));
    appendGameDetails(card, project);
    games.append(card);
  }
  document.querySelector("#work").hidden = !games.children.length;
}

const viewer = document.querySelector("#screenshot-viewer");
const viewerContent = document.querySelector("#screen");
const controls = viewer.querySelector(".switch");
let viewedProject;
let current;

function showMedia(step) {
  const {title, video, screenshots = []} = viewedProject;
  const total = Math.max(1, screenshots.length + Number(Boolean(video)));
  current = (current + step + total) % total;
  controls.hidden = total < 2;
  viewer.querySelector(".image-counter").textContent = (current + 1) + " / " + total;
  let item;
  if (video && current === 0) {
    item = createElement("video");
    item.src = mediaPath + video.file;
    item.poster = mediaPath + video.poster;
    item.setAttribute("aria-label", viewedProject.videoAlt || viewedProject.posterAlt || title + " demo");
    item.controls = true;
    item.playsInline = true;
    item.muted = true;
    item.autoplay = true;
  } else {
    const index = current - Number(Boolean(video));
    item = new Image();
    item.src = screenshots.length ? mediaPath + screenshots[index] : viewedProject.cover;
    item.alt = screenshots.length ? viewedProject.screenshotAlts?.[index] || title + " screenshot " + (index + 1)
      : viewedProject.coverAlt || title + " cover";
    item.classList.toggle("unreleased", unreleased(viewedProject));
  }
  item.onerror = () => {
    if (item.isConnected) viewerContent.replaceChildren("Preview unavailable");
  };
  viewerContent.querySelector("video")?.pause?.();
  viewerContent.replaceChildren(item);
}

function openViewer(project) {
  viewedProject = project;
  current = 0;
  document.querySelector("#viewer-title").textContent = project.title;
  showMedia(0);
  viewer.showModal();
}

document.querySelector("#back").onclick = () => showMedia(-1);
document.querySelector("#forward").onclick = () => showMedia(1);
document.querySelector("#close").onclick = () => viewer.close();
viewer.onclose = () => {
  if (!viewer.open) {
    viewerContent.querySelector("video")?.pause?.();
    viewerContent.replaceChildren();
  }
};
viewer.onclick = event => {
  if (event.target === viewer) viewer.close();
};
viewer.onkeydown = event => {
  if (event.target?.tagName === "VIDEO" || controls.hidden || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === "ArrowLeft") showMedia(-1);
  if (event.key === "ArrowRight") showMedia(1);
};

const statusLabels = {
  released: "Released",
  dev: "In development",
  paused: "On hold",
  prototype: "Prototype",
};

const projectList = document.querySelector("#list");

function createElement(tagName, text) {
  const element = document.createElement(tagName);
  if (text !== undefined) element.textContent = text;
  return element;
}

function createProjectEntry(project) {
  const row = createElement("div");
  row.className = "entry";
  if (project.id) row.id = project.id;
  const poster = project.video?.poster || project.screenshots?.[0];
  if (project.cover || poster) {
    const preview = createElement("button");
    preview.className = project.video ? "thumb video" : "thumb";
    const alt = project.video ? project.posterAlt : project.screenshotAlts?.[0];
    const action = project.video ? "Play demo of " : poster ? "View screenshots of " : "View cover of ";
    preview.setAttribute("aria-label", action + project.title);
    preview.append(thumbnail(project.cover || mediaPath + poster, project.cover && poster ? mediaPath + poster : null,
      project.cover ? project.coverAlt : alt, alt));
    preview.classList.toggle("unreleased", unreleased(project));
    preview.onclick = () => openViewer(project);
    row.append(preview);
  }
  const body = createElement("div");
  const heading = createElement("h3");
  const title = linkTo(project);
  title.textContent = project.title;
  heading.append(title);
  for (const {url, label} of project.links?.slice(1) || []) {
    const extra = createElement("a", label);
    extra.href = url;
    heading.append(extra);
  }
  const status = project.links?.length ? (statusLabels[project.status] || project.status) : "No public page";
  body.append(heading);
  if (project.category !== "games") body.append(createElement("p", project.description));
  appendGameDetails(body, project, true);
  const meta = createElement("small", project.tools);
  meta.append(createElement("span", status));
  row.append(body, meta);
  return row;
}

renderGames();
setupScenes();
projectList.append(...projects.filter(project => !isFeatured(project)).map(createProjectEntry));


