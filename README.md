# pi-roam-plugins

Three independent plugins for Pi Roam. Install just the ones you want.

| Plugin | Version | What you can do |
| --- | --- | --- |
| [Reader](plugins/oddship.reader/) | 0.1.0 | Follow RSS and Atom feeds, save a search and ask Pi to summarize unread articles. |
| [Scheduler](plugins/oddship.scheduler/) | 0.2.0 | Set a reminder for a session or wake its agent when a trusted local check changes. |
| [GenUI](plugins/oddship.genui/) | 0.1.0 | Explore interactive examples in the gallery and try forms, charts and diagrams in chat. |

## Install from a checkout

Target: Pi Roam 1.10 and Node.js 26.15.1 or later in the 26 series. You need owner access to install plugins.

1. Clone this repository to a directory you intend to keep.
2. Follow the installation instructions in the plugin’s README linked above. Each folder is a separate package. Run `pi-roam plugin install .` from that folder, not the repository root.
3. Review the requested permissions and apply the changes in Pi Roam.

**Scheduler requires a fresh installation.** It does not migrate schedules or permissions from another plugin.

Read the [security notes](SECURITY.md) before enabling plugins in a shared workspace. See [Contributing](CONTRIBUTING.md) for development and review guidelines.

## License and acknowledgements

Original work is available under the [MIT License](LICENSE). GenUI incorporates work from [ComicBit’s Generative UI for BB](https://github.com/ComicBit/bb-plugin-genui). Those portions remain under [Apache-2.0](plugins/oddship.genui/LICENSE-APACHE-2.0). See the [GenUI notice](plugins/oddship.genui/NOTICE) for attribution and changes.

## Contributor skill

The optional [pi-roam-native-ui](.agents/skills/pi-roam-native-ui/SKILL.md) skill helps you design and review Pi Roam plugin views. With project skills enabled, try this from the checkout or a plugin folder:

> @pi-roam-native-ui Review the feed list at phone width. Can I reach every action with the keyboard and return to the same article?

To use the skill in another project, copy `.agents/skills/pi-roam-native-ui/` into that project’s `.agents/skills/` directory, including both files in `references/`.
