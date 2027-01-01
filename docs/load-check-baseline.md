# Load check, first baseline, 2026-12-31

Real Google Chrome, visible window 1440 by 900, graphics card on. Milliseconds from the start of the page load.
Limits are for the middle value: first visit picture 500, movable 1000; repeat visit picture 150, movable 500. Any run over 3000 fails.

- A: https://map.aitransportationtools.com/demo/
- B: https://map.aitransportationtools.com/demo/#15/33.9095/-118.3265

| Address | Visit | First picture: middle / slowest (limit) | Map can be moved: middle / slowest (limit) | Over 3 s | Result |
|---|---|---|---|---|---|
| A | first | 329 / 431 (500) | 541 / 648 (1000) | 0 of 15 | pass |
| A | repeat | 192 / 228 (150) | 253 / 410 (500) | 0 of 15 | FAIL |
| B | first | 916 / 1111 (500) | 530 / 645 (1000) | 0 of 15 | FAIL |
| B | repeat | 559 / 634 (150) | 239 / 389 (500) | 0 of 15 | FAIL |

The page's first byte and the four phases, middle / slowest ("not seen": nothing on the network, the browser had it kept):

| Address | Visit | Page answered | Code started | Map file header read | First map piece in | First map drawing | Longest step |
|---|---|---|---|---|---|---|---|
| A | first | 97 / 137 | 354 / 433 | 503 / 607 | 466 / 547 | 895 / 1014 | firstRenderMs (392) |
| A | repeat | 120 / 150 | 197 / 235 | not seen / not seen | not seen / not seen | 559 / 644 | firstRenderMs (362) |
| B | first | 88 / 223 | 326 / 420 | 450 / 533 | 700 / 815 | 916 / 1111 | firstTileMs (250) |
| B | repeat | 126 / 156 | 201 / 240 | not seen / not seen | not seen / not seen | 559 / 634 | firstRenderMs (358) |
