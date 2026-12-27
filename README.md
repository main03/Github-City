# GitHub City

Turns a year of GitHub contributions into a 3D island city.

![A year of contributions as an island city](docs/screenshot.png)

- **Buildings** are days you coded. Taller means busier.
- **Parks** are days off.
- **Colors** follow the seasons, and a flag marks your busiest day.

## Run

```sh
npm install
npm run dev
```

Add `?user=NAME` to the URL to share a city. Press <kbd>H</kbd> to hide the controls and <kbd>R</kbd> to replay.

Built with Three.js, TypeScript and Vite. Data from [github-contributions-api](https://github.com/grubersjoe/github-contributions-api).
