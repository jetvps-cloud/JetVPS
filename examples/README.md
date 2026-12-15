# Compare VPS plans without placing an order

Use the public catalog to shortlist configurations before requesting a quote. No key or cloud account is needed for the JavaScript example. From the repository root run

```sh
npm ci
npm run build
node examples/shortlist.mjs de-fra 4
```

Outside the repository, install `@jetvps/sdk` with npm and copy [shortlist.mjs](shortlist.mjs). The arguments are the location code and minimum RAM in GB. The example sorts the returned plans by monthly price in rubles, checks availability for that location and shows up to five. A special offer may have account or term restrictions. Check the final amount using a quote. A catalog response does not reserve capacity.

## Try the same task over MCP

[Connect your client](../packages/mcp/README.md) with a dedicated read-only key. Keep it in the client's secret store. Review its enabled tools before running the prompt.

> Use list_locations and list_plans only. Filter for Frankfurt, at least 4 GB of RAM and current availability there. Show the five lowest monthly prices in RUB, plan codes, vCPUs, RAM, disk size and offer restrictions. Report missing values and whether the results are paginated. Do not create or pay for an order.

## Тот же сценарий по-русски

Запустите `node examples/shortlist.mjs de-cgn 8`, чтобы выбрать тарифы в Кёльне с памятью от 8 ГБ. Ключ для SDK не требуется. В таблице будет до пяти вариантов из ответа каталога. Для регулярной проверки можно [составить расписание cron](https://jetvps.cloud/tools/cron-generator/).

Для [клиента с MCP](https://jetvps.cloud/developers/) заведите отдельный ключ только для чтения. Не вставляйте его в чат. Пример задания агенту

> Используй только list_locations и list_plans. Выбери доступные в Кёльне VPS от 8 ГБ оперативной памяти. Выведи до пяти самых дешёвых тарифов за месяц в рублях. Укажи коды, процессоры, объём диска, условия акции и возможную неполноту ответа. Заказ не оформляй.

Сравнивайте результаты в одно время. При разнице в цене проверьте срок аренды, условия спецпредложения и доступность в выбранном городе.
