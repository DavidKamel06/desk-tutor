# Desk Tutor

/Build "Desk Tutor", a personal study helper for me, a Computer Engineering

(Datateknik) student at Chalmers. It watches my desk through a camera and helps

with problems from my textbooks and my handwritten work.

- Enable Lovable Cloud with email login (single user: me).

- Main "Study" page, desktop-first:

  - Left (≈60%): large video panel "Your desk" showing the flattened top-down

    page (the camera is the MacBook Air's built-in webcam; there is no Apple

    Desk View on this Mac, we build our own). Empty state: a setup guide with

    three setup choices: "Tilted lid", "Clip-on mirror", "Hold page up".

    Below: "Connect desk", "Check my work",

    "Next hint", "Explain this", "Make review cards".

  - Right (≈40%): conversation panel (tutor cards + my questions) and a text input.

  - Top bar: course selector (active courses only), current chapter chip,

    Voice on/off, language (English / Svenska), answer mode, hint level (1–3).

- Sidebar pages: "Study", "Courses", "Mistake log", "Review", "Settings".

- Render math in tutor messages with KaTeX ($...$ and $$...$$); render code

  blocks with syntax highlighting (my courses include programming).

- Calm, paper-like design, one accent color, large readable type.

Use placeholder handlers for now.

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/d04848de-a2e4-433b-91ea-e50c0bb9d3c8).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
