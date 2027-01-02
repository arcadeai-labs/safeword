// Safari only lets the keyboard scroll a region that can take focus, so a table joins the
// tab order while it overflows. Tables in hidden tabs are measured when they appear.
const observer = new ResizeObserver(entries => {
  for (const { target } of entries) {
    (target as HTMLTableElement).tabIndex = target.scrollWidth > target.clientWidth ? 0 : -1;
  }
});

for (const table of document.querySelectorAll('.sl-markdown-content table')) {
  observer.observe(table);
}
