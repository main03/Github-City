# GitHub City

Turns a year of GitHub contributions into a New York style skyline at dusk.

![A year of contributions as a skyline at dusk](docs/screenshot.png)

- **Buildings** are days you coded. Taller means busier.
- **Parks** are days off.
- **Boats** are merged pull requests, and **balloons** are your latest active repos.
- **Colors** follow the seasons, and a flag marks your busiest day.

## Run

```sh
npm install
npm run dev
```

Add `?user=NAME` to the URL to share a city. Press <kbd>H</kbd> to hide the controls, <kbd>R</kbd> to replay, <kbd>P</kbd> to pause and <kbd>F</kbd> to fly through.

Built with Three.js, TypeScript and Vite. Data from [github-contributions-api](https://github.com/grubersjoe/github-contributions-api) and GitHub's public API.
