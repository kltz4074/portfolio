const mediaURL=path=>/^(blob:|data:image\/)/.test(path)?path:'../'+path
// Switch scenes only when requested so the background stays quiet while reading.
function setupScenes() {
  const scenes = document.querySelectorAll(".scenes img");
  const label = document.querySelector("#scene-name");
  let current = 0;

  function changeScene(direction) {
    scenes[current].classList.remove("active");
    current = (current + direction + scenes.length) % scenes.length;
    scenes[current].classList.add("active");
    label.textContent = scenes[current].alt;
  }

  document.querySelector("#previous-scene").addEventListener("click", () => changeScene(-1));
  document.querySelector("#next-scene").addEventListener("click", () => changeScene(1));
}

// Featured games and screenshot viewer
const viewer = document.querySelector("#screenshot-viewer");
const viewerImage = viewer.querySelector("img");
const viewerCounter = viewer.querySelector(".image-counter");
const viewerControls = viewer.querySelector(".switch");

let viewedProject;
let viewerImageIndex = 0;

function renderGames() {
  const games = document.querySelector("#games");
  for (const project of projects) {
    if (!project.featured || !(project.screenshots?.length || project.cover || project.video)) continue;

    const card = createElement("article");
    const cover = createElement("button");
    if (project.accent) cover.style.setProperty("--cover-color", project.accent);
    const image = createElement("img");
    if (project.category === "games") showScreenshot(image, project, 0);
    else showCover(image, project);
    cover.setAttribute("aria-label", `View ${project.title} ${project.screenshots.length ? "screenshots" : "cover"}`);
    cover.addEventListener("click", () => openViewer(project));
    const title = createElement("span", project.title);
    title.className = "cover-title";
    cover.append(image, title);

    card.append(cover);
    if (project.video) appendDemo(card, project);
    if (project.category !== "games") card.append(createElement("p", project.description));
    for (const { label, url } of project.links ?? []) {
      const link = createElement("a", label);
      link.href = url;
      link.className = "out";
      card.append(link);
    }
    appendGameDetails(card, project, true);
    games.append(card);
  }
  document.querySelector("#work").hidden = !games.children.length;
}

function setupViewer() {
  document.querySelector("#back").addEventListener("click", () => moveViewerImage(-1));
  document.querySelector("#forward").addEventListener("click", () => moveViewerImage(1));
  document.querySelector("#close").addEventListener("click", () => viewer.close());
  viewer.addEventListener("click", event => {
    if (event.target === viewer) viewer.close();
  });
  viewer.addEventListener("keydown", event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "ArrowLeft") moveViewerImage(-1);
    if (event.key === "ArrowRight") moveViewerImage(1);
  });
}


function formatImageCount(index, total) {
  const format = number => String(number).padStart(2, "0");
  return `${format(index + 1)} / ${format(total)}`;
}

function showCover(image, project) {
  if (!project.cover) return showScreenshot(image, project, 0);
  image.src = mediaURL(project.cover);
  image.alt = project.coverAlt || project.title + " cover";
}

function showScreenshot(image, project, index) {
  if (!project.screenshots.length) {
    image.src = mediaURL(project.cover || project.video.poster);
    image.alt = (project.cover ? project.coverAlt : project.posterAlt) || project.title;
    return;
  }
  image.src = mediaURL(project.screenshots[index]);
  image.alt = project.screenshotAlts?.[index] || `${project.title} screenshot ${index + 1}`;
}

function moveViewerImage(direction) {
  const total = Math.max(1, viewedProject.screenshots.length);
  viewerImageIndex = (viewerImageIndex + direction + total) % total;

  showScreenshot(viewerImage, viewedProject, viewerImageIndex);
  viewerCounter.textContent = formatImageCount(viewerImageIndex, total);
  viewerControls.hidden = total < 2;
}

function openViewer(project, imageIndex = 0) {
  viewedProject = project;
  viewerImageIndex = imageIndex;
  moveViewerImage(0);
  viewer.showModal();
}

// Project catalog and filters

const categoryLabels = {
  games: "Games",
  tools: "Tools",
  apps: "Apps",
  mods: "Mods",
  lab: "Experiments",
};

for (const p of projects) categoryLabels[p.category] ??= p.category;
const statusLabels = {
  released: "Released",
  dev: "In development",
  paused: "On hold",
  prototype: "Prototypes",
};

const filterForm = document.querySelector("#project-filters");
const searchInput = document.querySelector("#search");
const categoryFilter = document.querySelector("#type");
const statusFilter = document.querySelector("#status");
const resetButton = filterForm.querySelector('button[type="reset"]');
const projectCount = document.querySelector("#count");
const projectList = document.querySelector("#list");

function createElement(tagName, text) {
  const element = document.createElement(tagName);
  if (text !== undefined) element.textContent = text;
  return element;
}

function addFilterOptions(select, emptyLabel, labels) {
  select.add(new Option(emptyLabel, ""));
  for (const [value, label] of Object.entries(labels)) {
    select.add(new Option(label, value));
  }
}

function appendDemo(container, project) {
  const video = createElement("video");
  video.src = mediaURL(project.video.file);
  video.poster = mediaURL(project.video.poster);
  video.setAttribute("aria-label", project.videoAlt || project.posterAlt || project.title + " demo");
  video.controls = true;
  video.playsInline = true;
  video.preload = "none";
  container.append(video);
}

function appendProjectMedia(container, project) {
  if (project.video) appendDemo(container, project);
  if (project.cover || project.screenshots?.length) {
    const button = createElement("button");
    const image = createElement("img");
    button.type = "button";
    button.setAttribute("aria-label", `View ${project.title} ${project.screenshots.length ? "screenshots" : "cover"}`);
    showCover(image, project);
    button.append(image);
    button.addEventListener("click", () => openViewer(project));
    container.append(button);
  }
}

function createProjectEntry(project) {
  const entry = createElement("details");
  const heading = createElement("summary");
  heading.append(createElement("span", project.title), createElement("small", project.tools));

  const body = createElement("div");
  body.className = "entry";

  const category = categoryLabels[project.category] || project.category;
  const status = statusLabels[project.status] || project.status;
  if (project.category !== "games") body.append(createElement("p", project.description));
  body.append(createElement("small", `${category} / ${status}`));

  const links = createElement("div");
  links.className = "links";
  for (const { label, url } of project.links ?? []) {
    const link = createElement("a", label);
    link.href = url;
    link.className = "out";
    links.append(link);
  }
  body.append(links);
  appendGameDetails(body, project, true);

  // Load media on the first expansion and pause video when the entry closes.
  entry.addEventListener("toggle", () => {
    if (!entry.open) {
      body.querySelector("video")?.pause();
    } else if (!body.querySelector("img, video")) {
      appendProjectMedia(body, project);
    }
  });

  entry.append(heading, body);
  return entry;
}

function updateFilters() {
  const query = searchInput.value.trim().toLowerCase();
  const category = categoryFilter.value;
  const status = statusFilter.value;
  const filtering = Boolean(query || category || status);
  let visibleCount = 0;

  projects.forEach((project, index) => {
    const entry = projectList.children[index];
    const searchableText = [
      project.title,
      project.category,
      categoryLabels[project.category],
      project.tools,
      project.description,
      ...(project.links ?? []).map(link => link.url),
    ].join(" ").toLowerCase();

    const matchesCategory = !category || project.category === category;
    const matchesStatus = !status || project.status === status;
    const matchesSearch = searchableText.includes(query);
    // Featured games are already displayed above. Include them in all searches.
    entry.hidden = filtering ? !(matchesCategory && matchesStatus && matchesSearch) : Boolean(project.featured);

    if (entry.hidden) {
      entry.querySelector("video")?.pause();
    } else {
      visibleCount++;
    }
  });

  projectCount.hidden = !filtering;
  projectCount.textContent = visibleCount ? `${visibleCount} / ${projects.length}` : "No matches";
  resetButton.hidden = !filtering;
}

addFilterOptions(categoryFilter, "All categories", categoryLabels);
addFilterOptions(statusFilter, "All statuses", statusLabels);
projectList.append(...projects.map(createProjectEntry));

filterForm.addEventListener("input", updateFilters);
filterForm.addEventListener("reset", () => requestAnimationFrame(updateFilters));
filterForm.addEventListener("submit", event => event.preventDefault());

// Pointer positions are relative to each surface, even after scrolling.
function setupPointerEffects() {
  const enabled = window.matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
  for (const surface of document.querySelectorAll(".intro, article button")) {
    surface.addEventListener("pointermove", event => {
      if (!enabled.matches || event.pointerType === "touch") return;
      const bounds = surface.getBoundingClientRect();
      const x = (event.clientX - bounds.left) / bounds.width;
      const y = (event.clientY - bounds.top) / bounds.height;
      surface.style.setProperty("--x", `${x * 100}%`);
      surface.style.setProperty("--y", `${y * 100}%`);
    });
    // Keep the last coordinates while CSS fades the light out.
  }
}

function setupNavigation() {
  for (const link of document.querySelectorAll('a[href^="#"]')) {
    const target = document.getElementById(link.hash.slice(1));
    if (!target) continue;

    link.addEventListener("click", event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      target.scrollIntoView({ block: "start" });
      if (window===window.top && location.hash !== link.hash) history.pushState(null, "", link.hash);
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
    });
  }
}

setupNavigation();
setupScenes();
renderGames();
setupPointerEffects();
setupViewer();
updateFilters();
