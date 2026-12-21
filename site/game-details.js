// Keep the primary link and gallery controls independent of the disclosure.
function appendGameDetails(container, game, alreadyListed = false) {
  if (game.category !== "games") return;
  const details = document.createElement("details");
  details.className = "game-details";
  function add(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    details.append(node);
    return node;
  }
  add("summary", "Game details");
  if (!alreadyListed && game.description) add("p", game.description);
  if (game.fullDescription) add("p", game.fullDescription);
  const fields = {
    releaseDate: "Release date", genres: "Genres", tags: "Tags", roles: "Contributions",
    team: "Team", jam: "Game jam", rankings: "Rankings", achievements: "Achievements"
  };
  if (!alreadyListed) Object.assign(fields, {tools: "Tools", status: "Status"});
  for (const [key, label] of Object.entries(fields)) {
    if (game[key]) add("p", label + " · " + game[key]);
  }
  if (!alreadyListed) {
    for (const {label, url} of game.links || []) {
      const link = document.createElement("a");
      link.href = url;
      link.textContent = label;
      add("p", "").append(link);
    }
  }
  if (details.children.length > 1) container.append(details);
}
