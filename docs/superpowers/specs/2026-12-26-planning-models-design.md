# Plan with AI model choice

## Goal

Plan with AI lets the traveller pick a provider, then a model from that provider. The picker marks the best model for planning that trip, and that model is selected first.

The trip assistant keeps the model already set on the server.

## Providers and models

Plan with AI offers a fixed list.

- DeepSeek: `deepseek-reasoner`, marked Best for planning, and `deepseek-chat`.
- Claude: `claude-opus-5-6`, marked Best for planning, and `claude-sonnet-5-6`.

Best means the strongest model for route and day quality. The mark applies within the chosen provider.

Plan with AI still opens on the provider the server already uses. That provider’s best planning model is selected first. Switching provider selects that provider’s best model again.

Each model shows its name and whether the provider is ready.

## Planning and rating

Plan with AI sends the provider and the model. The server accepts only a model from that provider’s list. An unknown model, or a model from the other provider, is rejected before planning starts. If no model is sent, the server uses that provider’s best planning model.

The chosen model plans every stage: profile, route, days, and review. DeepSeek stage settings do not replace a model chosen for Plan with AI. `deepseek-reasoner` keeps its longer timeout and larger reply room. Claude calls keep the thinking setting already used for Sonnet 5.6, including Opus 5.6.

The other provider rates the plan with its own best planning model. A Claude plan is rated by `deepseek-reasoner`. A DeepSeek plan is rated by Opus 5.6. If that rater’s key is missing, rating is skipped as it is today.

## Errors

A provider with no API key still appears, marked Add API key. Planning with that provider fails with the current message, and Standard Planning stays available.

A model that is not on the chosen provider’s list is rejected with a plain error. Planning does not start.

If the planning model fails or times out, the current Plan with AI error is shown.

## Checks

Unit tests cover the planning list, the Best for planning mark, the omitted-model default, and rejection of a model from the other provider.

Planner tests check that the chosen model is used for every planning stage, and that DeepSeek stage settings do not replace it. Rating tests check that Claude plans are rated by `deepseek-reasoner` and DeepSeek plans are rated by Opus 5.6.

The trip assistant still calls the server model.

A Plan with AI pass in the browser checks that choosing a provider shows that provider’s two models, marks the best one, and selects it first.
