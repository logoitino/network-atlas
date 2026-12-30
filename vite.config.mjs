import {darkMarkup,darkTheme} from './scripts/darkTheme.mjs';
export default {plugins:[darkMarkup()],css:{postcss:{plugins:[darkTheme()]}}};
