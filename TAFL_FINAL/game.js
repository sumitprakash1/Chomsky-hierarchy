const cards = document.querySelectorAll(".hg-card");
const dropzone = document.getElementById("hgDrop");

cards.forEach(card => {
    card.addEventListener("dragstart", () => {
        card.classList.add("dragging");
    });

    card.addEventListener("dragend", () => {
        card.classList.remove("dragging");
    });
});

dropzone.addEventListener("dragover", e => {
    e.preventDefault();
    dropzone.classList.add("active");

    const dragging = document.querySelector(".dragging");
    if (dragging) dropzone.appendChild(dragging);
});

dropzone.addEventListener("dragleave", () => {
    dropzone.classList.remove("active");
});

dropzone.addEventListener("drop", () => {
    dropzone.classList.remove("active");
});

function checkHierarchy() {
    const correct = ["REG", "CFL", "CSL", "RE"];
    const user = Array.from(dropzone.children).map(c => c.innerText.trim());
    const result = document.getElementById("hgResult");

    result.classList.remove("success", "error", "show");

    if (JSON.stringify(user) === JSON.stringify(correct)) {
        result.innerText = "🎉 Perfect! You nailed it!";
        result.classList.add("hg-result", "success");
    } else {
        result.innerText = "❌ Not quite! Try again.";
        result.classList.add("hg-result", "error");

        dropzone.classList.add("shake");
        setTimeout(() => dropzone.classList.remove("shake"), 300);
    }

    // trigger animation
    setTimeout(() => result.classList.add("show"), 10);
}

// Shuffle on load
(function shuffle() {
    const container = document.getElementById("hgCards");
    const items = Array.from(container.children);
    items.sort(() => Math.random() - 0.5);
    items.forEach(i => container.appendChild(i));
})();