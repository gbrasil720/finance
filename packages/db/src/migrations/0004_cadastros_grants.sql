-- Cadastros: no DELETE, rows are deactivated (ativo = false).
GRANT SELECT, INSERT, UPDATE ON pessoa, conta, centro_custo, forma_pagamento TO app_tenant;
