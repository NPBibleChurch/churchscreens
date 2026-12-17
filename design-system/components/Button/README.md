# Button

Buttons start actions. One primary (pine) per view, for the thing the page is for: "New slide", "Approve & publish", "Add block".

- `secondary` for everything else; `ghost` for low-weight actions inside cards ("Manage"); `danger` for Reject, Remove, Unpair (always with a confirm).
- Labels are verbs in sentence case, two or three words: "Submit for approval", not "Submit" or "SUBMIT".
- `size="sm"` inside dense rows and cards. Icon-only buttons need `aria-label`.
