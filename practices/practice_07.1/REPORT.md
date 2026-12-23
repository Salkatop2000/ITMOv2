# Практика 7.1. Автоматическое ревью кода

В тестовом PR добавлены калькулятор и модульные тесты. В функции `add` вместо сложения выполнялось вычитание. Обе модели обнаружили ошибку и предложили `return a + b`. [PR № 1](https://github.com/Salkatop2000/AI-itmo-practice-7/pull/1) · [Сценарий n8n](review.json)

| Проверка | Результат | Подтверждение |
|---|---|---|
| Открытие PR | `openai/gpt-4o-mini` разобрала ошибку и привела исправленный код. | [Комментарий к calculator.py](screenshots/02_primary_inline_review.png) |
| Команда `/make_other_ai_review` | В запуске № 10497 ветка `other` обошла проверку повторов. `openai/gpt-4.1-mini` кратко описала ошибку и отдельно предложила проверить деление на ноль в тестах. | [Executions](screenshots/04_second_execution.png) · [Комментарии](screenshots/05_second_inline_review.png) |
| Сохранение состояния | После публикации ревью узел Remember PR записал в `p7_reviews` идентификатор PR `5985524843`. | [Data Table](screenshots/03_reviews_table.png) |
| Повторный `/make_ai_review` | В запуске № 10498 узел Skip reviewed нашёл запись. Запуск завершился за 731 мс до загрузки файлов и вызова модели. | [Executions](screenshots/06_duplicate_skipped.png) |

Узел Hunks разделяет патч каждого файла по заголовкам `@@` и ведёт счётчики строк исходной и новой версий. Для каждого блока он выбирает первую добавленную строку справа либо первую удалённую слева, если добавлений нет. Узел Inline comments собирает результаты в одно ревью с указанием файла, стороны, строки и SHA коммита. В запуске № 10497 обработаны два блока, по одному для `calculator.py` и `test_calculator.py`. [Схема сценария](screenshots/01_review_editor.png) · [Изменённые файлы](https://github.com/Salkatop2000/AI-itmo-practice-7/pull/1/files)
