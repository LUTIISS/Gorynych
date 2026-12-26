// The fault that is mended in the film: the first time the page is opened the cart is empty, after a reload both mugs are in it.
const loads = Number(sessionStorage.loads ?? 0), n = loads > 0 ? 2 : 0, mark = document.getElementById("n");
mark.textContent = n; mark.dataset.n = n;
if (document.body.dataset.counts) sessionStorage.loads = loads + 1;
